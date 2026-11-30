import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { verifyToken, getTokenFromRequest } from '@/lib/auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// GET /api/employees - admin-only list of employees with screenshots.
// Light on purpose: only employee id, name and screenshot count.
// The Cleanup stats endpoint also sums the size of every screenshot
// image (SUM LENGTH over large base64 TEXT), which is slow and can
// time out, so the Download page must not use it to fill its dropdown.
export async function GET(req: NextRequest) {
  try {
    const token = getTokenFromRequest(req)
    if (!token || !verifyToken(token)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const res = await query(
      `SELECT employee_id,
              COALESCE(MAX(NULLIF(employee_name, '')), employee_id) AS employee_name,
              COUNT(*) AS screenshot_count
       FROM screenshots
       GROUP BY employee_id
       ORDER BY employee_name ASC`
    )
    const employees = res.rows.map((r: any) => ({
      employee_id: r.employee_id,
      employee_name: r.employee_name,
      screenshot_count: parseInt(r.screenshot_count, 10),
    }))
    return NextResponse.json({ employees })
  } catch (err) {
    console.error('Employees error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
