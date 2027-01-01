"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()}>
      PDF olarak kaydet
    </button>
  );
}
