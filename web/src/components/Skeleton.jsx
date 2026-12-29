import React from "react";

export default function Skeleton({ rows = 4 }) {
  return (
    <div className="skeleton" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <i key={i} style={{ width: `${[92, 70, 84, 58][i % 4]}%` }} />)}
    </div>
  );
}
