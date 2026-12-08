import { parseLineJson } from "@/lib/tickets/format-ticket";

export interface PublishedResultDTO {
  id: string;
  drawName: string;
  date: string;
  winningNumbers: string[];
  machineNumbers: string[];
  publishedAt: string;
}

export function slugifyDrawName(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "draw"
  );
}

export function formatPadTwoDigits(values: unknown[], fallback = "--"): string[] {
  return values.map((v) => {
    const str = String(v ?? "").trim();
    if (!str || str === "--") return fallback;
    const num = parseInt(str, 10);
    if (!isNaN(num)) return String(num).padStart(2, "0");
    return str.padStart(2, "0");
  });
}

export function formatWinningNumberRow(row: any): PublishedResultDTO {
  const payload = parseLineJson(row.numbers);

  let winningNumbers: string[] = [];
  if (Array.isArray(payload.winningNumbers)) {
    winningNumbers = formatPadTwoDigits(payload.winningNumbers);
  } else if (Array.isArray(row.numbers)) {
    winningNumbers = formatPadTwoDigits(row.numbers);
  }

  let machineNumbers: string[] = [];
  if (Array.isArray(payload.machineNumbers)) {
    machineNumbers = formatPadTwoDigits(payload.machineNumbers, "--");
  }

  const publishedAtDate = row.publishedAt ? new Date(row.publishedAt) : new Date();
  const dateStr =
    typeof payload.date === "string" && payload.date
      ? payload.date
      : publishedAtDate.toISOString().slice(0, 10);

  const drawName =
    typeof payload.drawName === "string" && payload.drawName
      ? payload.drawName
      : row.draw?.drawNumber || "5/90 Draw";

  return {
    id: row.id,
    drawName,
    date: dateStr,
    winningNumbers,
    machineNumbers,
    publishedAt: publishedAtDate.toISOString(),
  };
}
