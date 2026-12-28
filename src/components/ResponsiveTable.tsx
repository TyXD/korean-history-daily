import React, { useId, useState } from 'react';
import { Table2, LayoutList } from 'lucide-react';
import type { SummaryTable } from '../types/study';

interface ResponsiveTableProps {
  table: SummaryTable;
}

export function ResponsiveTable({ table }: ResponsiveTableProps) {
  const captionId = useId();
  const [mode, setMode] = useState<'grid' | 'cards'>('grid');

  return (
    <div className="structured-table-box">
      <div className="structured-table-box__bar">
        <span id={captionId} className="structured-table-box__title">
          {table.caption}
        </span>
        <div className="table-mode-switch" role="group" aria-label="표 보기 방식 전환">
          <button
            type="button"
            className="table-mode-btn"
            aria-pressed={mode === 'grid'}
            onClick={() => setMode('grid')}
          >
            <Table2 size={13} aria-hidden="true" />
            <span>표</span>
          </button>
          <button
            type="button"
            className="table-mode-btn"
            aria-pressed={mode === 'cards'}
            onClick={() => setMode('cards')}
          >
            <LayoutList size={13} aria-hidden="true" />
            <span>카드</span>
          </button>
        </div>
      </div>

      {mode === 'grid' ? (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={captionId}
          className="clean-table-scroll"
        >
          <table className="clean-grid-table">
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
      ) : (
        <div className="table-cards-list" role="region" aria-labelledby={captionId}>
          {table.rows.map((row, rIdx) => (
            <div key={rIdx} className="table-card-item">
              <div className="table-card-item__head">{row[0]}</div>
              <dl className="table-card-item__dl">
                {row.slice(1).map((cell, cIdx) => (
                  <div key={cIdx} className="table-card-item__row">
                    <dt>{table.headers[cIdx + 1] || `항목 ${cIdx + 1}`}</dt>
                    <dd>{cell}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
