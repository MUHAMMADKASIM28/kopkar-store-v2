export function downloadCSV(
  data: any[],
  headers: { key: string; label: string }[],
  filename: string
) {
  if (!data || data.length === 0) return;

  // Gunakan TITIK KOMA (;) dan deklarasi sep=; agar Excel memecah data per kolom
  const separator = ";";

  const headerRow = headers.map((h) => `"${h.label}"`).join(separator);

  const dataRows = data.map((row) => {
    return headers
      .map((h) => {
        let cell =
          row[h.key] === null || row[h.key] === undefined ? "" : row[h.key];
        cell = String(cell).replace(/"/g, '""');
        return `"${cell}"`;
      })
      .join(separator);
  });

  const csvContent =
    "\uFEFF" + ["sep=" + separator, headerRow, ...dataRows].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}