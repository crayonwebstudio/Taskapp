'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Download, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import TopNav from '@/components/TopNav'

interface EmployeeStat {
  employee_id: string
  employee_name: string
  screenshot_count: number
}

interface Preview {
  screenshot_count: number
  screenshot_size: string
  date_from: string
  date_to: string
  employee_id: string
}

export default function DownloadPage() {
  const router = useRouter()
  const [employees, setEmployees] = useState<EmployeeStat[]>([])
  const [employeeId, setEmployeeId] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [loading, setLoading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const token = localStorage.getItem('token')
    if (!token) {
      router.push('/login')
      return
    }
    fetch('/api/employees', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (res.status === 401) router.push('/login')
        return res.json()
      })
      .then((data) => setEmployees(data.employees || []))
      .catch(() => setEmployees([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const buildQuery = () => {
    const params = new URLSearchParams()
    params.set('date_from', dateFrom)
    params.set('date_to', dateTo)
    if (employeeId) params.set('employee_id', employeeId)
    return params
  }

  const handlePreview = async () => {
    if (!dateFrom || !dateTo) {
      setMessage('Pick a date from and a date to first.')
      return
    }
    const token = localStorage.getItem('token')
    if (!token) {
      router.push('/login')
      return
    }
    setLoading(true)
    setMessage('')
    setPreview(null)
    try {
      const params = buildQuery()
      params.set('preview', '1')
      const res = await fetch(`/api/download?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) {
        setMessage(data.error || 'Could not check that range')
      } else {
        setPreview(data)
      }
    } catch {
      setMessage('Could not check that range')
    }
    setLoading(false)
  }

  const handleDownload = async () => {
    if (!dateFrom || !dateTo) {
      setMessage('Pick a date from and a date to first.')
      return
    }
    const token = localStorage.getItem('token')
    if (!token) {
      router.push('/login')
      return
    }
    setDownloading(true)
    setMessage('')
    try {
      const res = await fetch(`/api/download?${buildQuery()}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        setMessage(data.error || 'Download failed')
        setDownloading(false)
        return
      }
      const blob = await res.blob()
      const disposition = res.headers.get('Content-Disposition') || ''
      const match = disposition.match(/filename="([^"]+)"/)
      const filename = match ? match[1] : 'screenshots.zip'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      setMessage(`Downloaded ${filename}. Keep the archive, then delete that range from Cleanup when you no longer need it in TaskApp.`)
    } catch {
      setMessage('Download failed')
    }
    setDownloading(false)
  }

  const selected = employees.find((e) => e.employee_id === employeeId)

  return (
    <div className="min-h-screen bg-muted/40">
      <TopNav subtitle="Download" />
      <main className="container px-4 py-6 space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Download className="h-4 w-4" />
              Download images with log
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Pick a date range, optionally one employee, and download a ZIP archive.
              The ZIP holds the images in folders by employee and date, plus log.csv
              with one row per image (file, employee, project, task, captured time),
              and the inactive logs for the same range. Download first, then delete
              the older images from Cleanup.
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Limit: at most 31 days and 3000 images per archive. For a bigger range,
              download it in smaller date ranges.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-wrap items-end gap-4">
              <div className="grid gap-2">
                <Label htmlFor="employee">Employee</Label>
                <select
                  id="employee"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">All employees</option>
                  {employees.map((e) => (
                    <option key={e.employee_id} value={e.employee_id}>
                      {e.employee_name} ({e.employee_id}) - {e.screenshot_count} images
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="dateFrom">Date From</Label>
                <Input id="dateFrom" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="dateTo">Date To</Label>
                <Input id="dateTo" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
              </div>
              <Button variant="outline" onClick={handlePreview} disabled={loading}>
                {loading ? 'Checking...' : 'Check how many'}
              </Button>
              <Button onClick={handleDownload} disabled={downloading}>
                <Download className="h-4 w-4" />
                {downloading ? 'Downloading...' : 'Download ZIP'}
              </Button>
            </div>
            {selected && (
              <p className="mt-3 text-sm text-muted-foreground">
                {selected.employee_name} has {selected.screenshot_count} images in total.
              </p>
            )}
            {employees.length === 0 && (
              <p className="mt-3 text-sm text-muted-foreground">
                No employees loaded yet. If this stays empty, reload the page.
              </p>
            )}
            {preview && (
              <p className="mt-3 text-sm">
                Ready: <strong>{preview.screenshot_count} images, {preview.screenshot_size}</strong>
                {' '}for {preview.employee_id === 'all' ? 'all employees' : preview.employee_id},
                {' '}{preview.date_from} to {preview.date_to}.
              </p>
            )}
            {message && <p className="mt-3 text-sm text-muted-foreground">{message}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">
              After the download finishes, open Cleanup to delete the same date range.
            </p>
            <Button variant="outline" className="mt-3" onClick={() => router.push('/cleanup')}>
              <Trash2 className="h-4 w-4" />
              Go to Cleanup
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
