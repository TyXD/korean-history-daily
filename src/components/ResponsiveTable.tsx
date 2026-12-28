import React, { useId } from 'react';
import type { SummaryTable } from '../types/study';

interface ResponsiveTableProps {
  table: SummaryTable;
}

export function ResponsiveTable({ table }: ResponsiveTableProps) {
  const captionId = useId();

  const labelVars: Record<string, string> = {};
  table.headers.forEach((h, idx) => {
    labelVars[`--label-${idx + 1}`] = `"${h.replace(/"/g, "'")}"`;
  });

  return (
    <div
      tabIndex={0}
      role="region"
      aria-labelledby={captionId}
      className="table-wrapper"
    >
      <table style={labelVars as React.CSSProperties}>
        <caption id={captionId}>{table.caption}</caption>
        <thead>
          <tr>
            {table.headers.map((header, idx) => (
              <th key={idx} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {row.map((cell, cIdx) =>
                cIdx === 0 ? (
                  <th key={cIdx} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={cIdx}>{cell}</td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
