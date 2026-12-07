export interface FormattedTicketDTO {
  id: string;
  ticketNumber: string;
  bookingCode: string;
  userId: string;
  customerPhone: string;
  customerName: string | null;
  momoPhone: string | null;
  momoProvider: string | null;
  drawName: string;
  gameType: string;
  numbers: number[];
  bankerNumber: number | null;
  lines: number;
  stakePerLine: number;
  totalStakeMinor: number;
  totalStakeGhs: number;
  minWinGhs: number;
  status: string;
  adminConfirmed: boolean;
  createdAt: string;
  dateKey: string;
}

export function parseLineJson(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (typeof raw === "object") {
    return raw as Record<string, any>;
  }
  return {};
}

export function formatDbTicket(ticket: any): FormattedTicketDTO {
  const firstLine = Array.isArray(ticket.lines) ? ticket.lines[0] : null;
  const lineData = parseLineJson(firstLine?.numbers);

  let numbers: number[] = [];
  if (Array.isArray(lineData.numbers)) {
    numbers = lineData.numbers.filter((n: unknown) => typeof n === "number");
  } else if (Array.isArray(lineData.primaryNumbers)) {
    numbers = lineData.primaryNumbers.filter(
      (n: unknown) => typeof n === "number"
    );
  } else if (Array.isArray(firstLine?.numbers)) {
    numbers = firstLine.numbers.filter((n: unknown) => typeof n === "number");
  }

  const totalStakeMinor = Number(ticket.totalStakeMinor ?? 0);
  const potentialPayoutMinor = Number(ticket.potentialPayout ?? 0);
  const createdAtDate = ticket.createdAt
    ? new Date(ticket.createdAt)
    : new Date();

  const minWinGhs =
    typeof lineData.minWin === "number" && lineData.minWin > 0
      ? lineData.minWin
      : potentialPayoutMinor / 100;

  return {
    id: ticket.id,
    ticketNumber: ticket.ticketNumber,
    bookingCode: ticket.bookingCode,
    userId: ticket.userId,
    customerPhone: ticket.user?.phoneNumber || lineData.momoPhone || "Customer",
    customerName: ticket.user?.profile?.fullName || null,
    momoPhone: lineData.momoPhone || null,
    momoProvider: lineData.momoProvider || null,
    drawName:
      lineData.drawName || ticket.draw?.drawNumber || "National 5/90 Draw",
    gameType: lineData.gameType || "Standard",
    numbers,
    bankerNumber:
      typeof lineData.bankerNumber === "number" ? lineData.bankerNumber : null,
    lines: typeof lineData.lines === "number" ? lineData.lines : 1,
    stakePerLine:
      typeof lineData.stakePerLine === "number"
        ? lineData.stakePerLine
        : totalStakeMinor / 100,
    totalStakeMinor,
    totalStakeGhs: totalStakeMinor / 100,
    minWinGhs,
    status: ticket.status,
    adminConfirmed: Boolean(lineData.adminConfirmed),
    createdAt: createdAtDate.toISOString(),
    dateKey: createdAtDate.toISOString().slice(0, 10),
  };
}

export function getGhanaDateKey(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}
