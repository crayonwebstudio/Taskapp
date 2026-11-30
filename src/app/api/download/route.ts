import { NextRequest, NextResponse } from 'next/server'
import archiver from 'archiver'
import { PassThrough } from 'stream'
import { query } from '@/lib/db'
import { verifyToken, getTokenFromRequest } from '@/lib/auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Download images as a ZIP archive, with a log file inside.
// GET /api/download?date_from=YYYY-MM-DD&date_to=YYYY-MM-DD&employee_id=HR-EMP-00001
//   employee_id is optional, blank means all employees.
//   preview=1 returns only { count, bytes, size } so the UI can show
//   what the archive will hold before downloading it.
//   Without preview, returns a ZIP with:
//     images/<employee_id>/<YYYY-MM-DD>/<HHMMSS>_<id>.png
//     log.csv - one row per screenshot: file, employee, project, task,
//       captured_at, status (included or skipped, e.g. old rows whose
//       image is not stored as base64 any more)
//     inactive-logs.csv and inactive-work-logs.csv for the same
//       employee and date range, when any exist.
//   Limits: date range is required, at most 31 days, at most 3000
//   images per archive. Download in smaller ranges when there are more.
//   Images are streamed in batches of 100, so a large archive does not
//   hold every image in memory at once.

const MAX_DAYS = 31
const MAX_IMAGES = 3000
const BATCH = 100

function requireAdmin(req: NextRequest) {
  const token = getTokenFromRequest(req)
  if (!token) return null
  return verifyToken(token)
}

function formatBytes(n: number) {
  if (!n || n <= 0) return '0 MB'
  const mb = n / (1024 * 1024)
  if (mb < 1) return `${Math.round(n / 1024)} KB`
  return `${mb.toFixed(1)} MB`
}

function csvEscape(v: any) {
  const s = v === null || v === undefined ? '' : String(v)
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

function parseDates(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const dateFrom = searchParams.get('date_from') || ''
  const dateTo = searchParams.get('date_to') || ''
  const employeeId = searchParams.get('employee_id') || ''
  const preview = searchParams.get('preview') === '1'
  return { dateFrom, dateTo, employeeId, preview }
}

export async function GET(req: NextRequest) {
  try {
    if (!requireAdmin(req)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const { dateFrom, dateTo, employeeId, preview } = parseDates(req)
    if (!dateFrom || !dateTo) {
      return NextResponse.json(
        { error: 'date_from and date_to are both required (YYYY-MM-DD)' },
        { status: 400 }
      )
    }
    const from = new Date(dateFrom + 'T00:00:00')
    const to = new Date(dateTo + 'T00:00:00')
    if (isNaN(from.getTime()) || isNaN(to.getTime()) || to < from) {
      return NextResponse.json(
        { error: 'Invalid date range' },
        { status: 400 }
      )
    }
    const days = Math.round((to.getTime() - from.getTime()) / 86400000) + 1
    if (days > MAX_DAYS) {
      return NextResponse.json(
        { error: `Date range is ${days} days, maximum is ${MAX_DAYS} days per archive. Download in smaller ranges.` },
        { status: 400 }
      )
    }

    const conds: string[] = ['captured_at >= $1', 'captured_at <= $2']
    const params: any[] = [dateFrom, dateTo + ' 23:59:59']
    let idx = 3
    if (employeeId) {
      conds.push(`employee_id = $${idx}`)
      params.push(employeeId)
      idx++
    }
    const where = `WHERE ${conds.join(' AND ')}`

    const countRes = await query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(image_url)), 0)::bigint AS bytes FROM screenshots ${where}`,
      params
    )
    const count = parseInt(countRes.rows[0].n, 10)
    const bytes = parseInt(countRes.rows[0].bytes, 10)
    if (count === 0) {
      return NextResponse.json(
        { error: 'No screenshots found for that employee and date range' },
        { status: 404 }
      )
    }
    if (count > MAX_IMAGES) {
      return NextResponse.json(
        { error: `${count} screenshots in that range, maximum is ${MAX_IMAGES} per archive. Narrow the date range or pick one employee.` },
        { status: 400 }
      )
    }
    if (preview) {
      return NextResponse.json({
        screenshot_count: count,
        screenshot_bytes: bytes,
        screenshot_size: formatBytes(bytes),
        date_from: dateFrom,
        date_to: dateTo,
        employee_id: employeeId || 'all',
      })
    }

    // Stream the ZIP: images in batches, log files built as we go.
    // The response must be returned BEFORE the archive is built.
    // Finalizing first would buffer the whole ZIP in memory with no
    // reader attached, which closed the connection on large archives.
    const archive = archiver('zip', { zlib: { level: 1 } })
    const stream = new PassThrough()
    archive.pipe(stream)
    archive.on('error', (err: any) => stream.destroy(err))

    const who = employeeId ? employeeId.replace(/[^A-Za-z0-9_-]/g, '') : 'all'
    const filename = `screenshots_${who}_${dateFrom}_to_${dateTo}.zip`

    const response = new NextResponse(stream as any, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    })

    // Build the archive in the background, after the response is returned,
    // so the ZIP streams to the browser as it is created.
    const buildArchive = async () => {
    const logLines: string[] = [
      'file,employee_id,employee_name,project_id,project_name,task_id,captured_at,status',
    ]
    let included = 0
    let skipped = 0

    const listParams = [...params]
    for (let offset = 0; offset < count; offset += BATCH) {
      const rows = await query(
        `SELECT id, employee_id, employee_name, project_id, project_name,
                task_id, captured_at, created_at, image_url
         FROM screenshots ${where}
         ORDER BY captured_at ASC, id ASC
         LIMIT $${idx} OFFSET $${idx + 1}`,
        [...listParams, BATCH, offset]
      )
      for (const r of rows.rows) {
        const captured = new Date(r.captured_at)
        const day = isNaN(captured.getTime())
          ? 'unknown-date'
          : captured.toISOString().slice(0, 10)
        const time = isNaN(captured.getTime())
          ? 'unknown-time'
          : captured.toISOString().slice(11, 19).replace(/:/g, '')
        const safeEmp = String(r.employee_id || 'unknown').replace(/[^A-Za-z0-9_-]/g, '')
        const file = `images/${safeEmp}/${day}/${time}_${r.id}.png`
        const raw = String(r.image_url || '')
        const b64 = raw.startsWith('data:')
          ? raw.split(',', 2)[1] || ''
          : raw
        const isBase64 = /^[A-Za-z0-9+/=\s]+$/.test(b64) && b64.length > 100
        if (!isBase64) {
          skipped++
          logLines.push(
            [file, r.employee_id, r.employee_name, r.project_id, r.project_name,
             r.task_id, r.captured_at, 'skipped_no_image_data'].map(csvEscape).join(',')
          )
          continue
        }
        try {
          const buf = Buffer.from(b64, 'base64')
          if (buf.length < 100) throw new Error('too small')
          archive.append(buf, { name: file })
          included++
          logLines.push(
            [file, r.employee_id, r.employee_name, r.project_id, r.project_name,
             r.task_id, r.captured_at, 'included'].map(csvEscape).join(',')
          )
        } catch {
          skipped++
          logLines.push(
            [file, r.employee_id, r.employee_name, r.project_id, r.project_name,
             r.task_id, r.captured_at, 'skipped_bad_image_data'].map(csvEscape).join(',')
          )
        }
      }
    }

    // Inactive logs for the same employee and date range, as CSVs.
    const logConds: string[] = ['created_at >= $1', 'created_at <= $2']
    const logParams: any[] = [dateFrom, dateTo + ' 23:59:59']
    let logIdx = 3
    if (employeeId) {
      logConds.push(`employee_id = $${logIdx}`)
      logParams.push(employeeId)
      logIdx++
    }
    const logWhere = `WHERE ${logConds.join(' AND ')}`
    for (const [table, file] of [
      ['inactive_logs', 'inactive-logs.csv'],
      ['inactive_work_logs', 'inactive-work-logs.csv'],
    ] as const) {
      const res = await query(
        `SELECT id, employee_id, employee_name, last_seen, minutes_idle,
                reason, created_at FROM ${table} ${logWhere} ORDER BY created_at ASC`,
        logParams
      )
      const lines = ['id,employee_id,employee_name,last_seen,minutes_idle,reason,created_at']
      for (const r of res.rows) {
        lines.push(
          [r.id, r.employee_id, r.employee_name, r.last_seen, r.minutes_idle,
           r.reason, r.created_at].map(csvEscape).join(',')
        )
      }
      archive.append(lines.join('\n') + '\n', { name: file })
    }

    archive.append(logLines.join('\n') + '\n', { name: 'log.csv' })
    await archive.finalize()
    }
    buildArchive().catch((err: any) => {
      console.error('Download archive error:', err)
      stream.destroy(err)
    })
    return response
  } catch (err) {
    console.error('Download error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
