'use client';

import { useState } from 'react';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/table';
import { getAxisMax } from '@/lib/utils/chart';
import type { DailyWork } from '@/lib/utils/reports';

const WIDTH = 960;
const HEIGHT = 240;
const LEFT = 48;
const TOP = 12;
const PLOT_WIDTH = WIDTH - LEFT - 8;
const PLOT_HEIGHT = HEIGHT - TOP - 24;
const BASELINE = TOP + PLOT_HEIGHT;
const MAX_BAR_WIDTH = 24;
const GAP = 2;
const TOOLTIP_WIDTH = 150;

// 色の見分けにくい人にも区別できる組み合わせ
const SERIES = [
  { key: 'receivingCount', label: '入荷検品', color: '#257de0' },
  { key: 'pickingCount', label: 'ピッキング', color: '#f47230' },
] as const;

const formatDay = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

// 上だけ角を丸めた棒
function getBarPath(x: number, y: number, width: number, height: number): string {
  const r = Math.min(4, width / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
}

export function OperationsChart({ days }: { days: DailyWork[] }) {
  const [active, setActive] = useState<number | null>(null);

  const max = getAxisMax(Math.max(...days.map((d) => d.receivingCount + d.pickingCount)));
  const slot = PLOT_WIDTH / days.length;
  const barWidth = Math.min(MAX_BAR_WIDTH, slot - GAP);
  const labelStep = Math.ceil(days.length / 12);
  const toHeight = (value: number) => (value / max) * PLOT_HEIGHT;

  return (
    <div>
      <ul className="mb-2 flex gap-4 text-sm text-gray-700">
        {SERIES.map(({ key, label, color }) => (
          <li key={key} className="flex items-center gap-1.5">
            <svg width="12" height="12" aria-hidden="true"><rect width="12" height="12" rx="2" fill={color} /></svg>
            {label}
          </li>
        ))}
      </ul>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full text-gray-600"
        role="img"
        aria-label="日別の作業件数のグラフ。件数は「日別の件数を表で見る」で確認できます"
        onMouseLeave={() => setActive(null)}
      >
        {[0, max / 2, max].map((value) => {
          const y = BASELINE - toHeight(value);
          return (
            <g key={value}>
              <line x1={LEFT} x2={WIDTH - 8} y1={y} y2={y} stroke={value === 0 ? '#9ca3af' : '#e5e7eb'} />
              <text x={LEFT - 8} y={y + 4} textAnchor="end" fontSize="12" fill="currentColor">
                {value.toLocaleString('ja-JP')}
              </text>
            </g>
          );
        })}
        {days.map((day, i) => {
          const x = LEFT + slot * i + (slot - barWidth) / 2;
          let bottom = BASELINE;
          const segments = SERIES.filter(({ key }) => day[key] > 0);
          return (
            <g key={day.date}>
              {segments.map(({ key, color }, n) => {
                const height = toHeight(day[key]);
                const y = bottom - height;
                bottom = y;
                // 積み上げた棒の境目を、すき間で分ける
                const visibleHeight = Math.max(n > 0 ? height - GAP : height, 1);
                const isTop = n === segments.length - 1;
                return isTop
                  ? <path key={key} d={getBarPath(x, y, barWidth, visibleHeight)} fill={color} />
                  : <rect key={key} x={x} y={y} width={barWidth} height={visibleHeight} fill={color} />;
              })}
              {i % labelStep === 0 && (
                <text x={LEFT + slot * (i + 0.5)} y={HEIGHT - 6} textAnchor="middle" fontSize="12" fill="currentColor">
                  {formatDay(day.date)}
                </text>
              )}
              <rect
                x={LEFT + slot * i}
                y={TOP}
                width={slot}
                height={PLOT_HEIGHT}
                fill="#111827"
                fillOpacity={i === active ? 0.06 : 0}
                onMouseEnter={() => setActive(i)}
              />
            </g>
          );
        })}
        {active !== null && <Tooltip day={days[active]} center={LEFT + slot * (active + 0.5)} />}
      </svg>
      <details className="mt-2 text-sm text-gray-700">
        <summary className="cursor-pointer text-blue-600">日別の件数を表で見る</summary>
        <Table className="mt-2">
          <Thead>
            <Tr>
              <Th>日付</Th>
              {SERIES.map(({ key, label }) => <Th key={key} className="text-right">{label}</Th>)}
            </Tr>
          </Thead>
          <Tbody>
            {days.map((day) => (
              <Tr key={day.date}>
                <Td>{day.date}</Td>
                {SERIES.map(({ key }) => (
                  <Td key={key} className="text-right">{day[key].toLocaleString('ja-JP')}</Td>
                ))}
              </Tr>
            ))}
          </Tbody>
        </Table>
      </details>
    </div>
  );
}

function Tooltip({ day, center }: { day: DailyWork; center: number }) {
  // 棒を隠さないように横へずらし、右端でははみ出さないように左へ置く
  const x = center + 20 + TOOLTIP_WIDTH > WIDTH ? center - 20 - TOOLTIP_WIDTH : center + 20;
  return (
    <g transform={`translate(${x},${TOP})`} pointerEvents="none" fontSize="12">
      <rect width={TOOLTIP_WIDTH} height="70" rx="6" fill="white" stroke="#d1d5db" />
      <text x="12" y="20" fill="#111827" fontWeight="600">{formatDay(day.date)}</text>
      {SERIES.map(({ key, label, color }, i) => (
        <g key={key} transform={`translate(12,${38 + i * 18})`} fill="#374151">
          <rect y="-9" width="10" height="10" rx="2" fill={color} />
          <text x="16">{label}</text>
          <text x={TOOLTIP_WIDTH - 24} textAnchor="end" fontWeight="600">{day[key].toLocaleString('ja-JP')}件</text>
        </g>
      ))}
    </g>
  );
}
