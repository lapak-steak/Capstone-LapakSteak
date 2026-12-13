import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { number } from '../../utils/format'

export function Trend({ data, series, bars = false, formatYAxis }) {
  if (!data.length) return <p className="empty">Belum ada data untuk periode ini.</p>
  const Chart = bars ? BarChart : AreaChart
  const Series = bars ? Bar : Area
  return <div className="chart chart-entrance"><ResponsiveContainer width="100%" height="100%" minWidth={0}>
    <Chart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 5 }}>
      <CartesianGrid stroke="#e8edf5" vertical={false} />
      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
      <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11 }} tickFormatter={formatYAxis} width={formatYAxis ? 'auto' : undefined} />
      <Tooltip formatter={value => typeof value === 'number' ? number(value) : value} />{series.length > 1 && <Legend />}
      {series.map(([key, name, color = '#b54700']) => <Series key={key} dataKey={key} name={name} fill={color} fillOpacity={bars ? 1 : .15} stroke={color} type="linear" dot={!bars} isAnimationActive={false} />)}
    </Chart>
  </ResponsiveContainer></div>
}

export function Donut({ data, format, palette }) {
  const rows = data.filter(row => row.value > 0)
  const sum = rows.reduce((count, row) => count + row.value, 0)
  if (!sum) return <p className="empty">Belum ada data untuk periode ini.</p>
  return <>
    <div className="chart-entrance relative h-52">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <PieChart>
          <Pie data={rows} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="78%" isAnimationActive={false} stroke="none">
            {rows.map((row, index) => <Cell key={row.name} fill={palette[index % palette.length]} />)}
          </Pie>
          <Tooltip formatter={format} />
        </PieChart>
      </ResponsiveContainer>
      <strong className="pointer-events-none absolute inset-0 grid place-items-center text-center">{format(sum)}</strong>
    </div>
    <ul className="donut-legend grid gap-2" aria-label="Daftar kategori pemakaian" tabIndex={rows.length > 4 ? 0 : undefined}>
      {rows.map((row, index) => <li key={row.name} className="heading">
        <span><span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: palette[index % palette.length] }} />{row.name}</span>
        <strong>{Math.round(row.value / sum * 100)}%</strong>
      </li>)}
    </ul>
  </>
}
