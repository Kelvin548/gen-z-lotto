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
  wonAmountGhs: number;
  matchedNumbers: number[];
  winnerNotified: boolean;
  winnerMessage: string | null;
  payoutTransferred: boolean;
  payoutReference: string | null;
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

function coerceNumbers(rawArr: unknown): number[] {
  if (!Array.isArray(rawArr)) return [];
  return rawArr
    .map((n) => (typeof n === "number" ? n : Number(n)))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 90);
}

export function formatDbTicket(ticket: any): FormattedTicketDTO {
  const firstLine = Array.isArray(ticket.lines) ? ticket.lines[0] : null;
  const lineData = parseLineJson(firstLine?.numbers);

  let numbers: number[] = [];
  if (Array.isArray(lineData.numbers)) {
    numbers = coerceNumbers(lineData.numbers);
  } else if (Array.isArray(lineData.primaryNumbers)) {
    numbers = coerceNumbers(lineData.primaryNumbers);
  } else if (Array.isArray(firstLine?.numbers)) {
    numbers = coerceNumbers(firstLine.numbers);
  }

  const parsedBanker =
    lineData.bankerNumber !== null &&
    lineData.bankerNumber !== undefined &&
    String(lineData.bankerNumber).trim() !== ""
      ? Number(lineData.bankerNumber)
      : null;

  if (
    numbers.length === 0 &&
    parsedBanker !== null &&
    !isNaN(parsedBanker) &&
    parsedBanker >= 1
  ) {
    numbers = [parsedBanker];
  }

  const totalStakeMinor = Number(ticket.totalStakeMinor ?? 0);
  const potentialPayoutMinor = Number(ticket.potentialPayout ?? 0);
  const createdAtDate = ticket.createdAt
    ? new Date(ticket.createdAt)
    : new Date();

  const parsedMinWin = Number(lineData.minWin);
  const minWinGhs =
    !isNaN(parsedMinWin) && parsedMinWin > 0
      ? parsedMinWin
      : potentialPayoutMinor / 100;

  const parsedStakePerLine = Number(lineData.stakePerLine);
  const parsedLines = Number(lineData.lines);
  const parsedWonAmount = Number(lineData.wonAmountGhs);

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
      parsedBanker !== null && !isNaN(parsedBanker) ? parsedBanker : null,
    lines: !isNaN(parsedLines) && parsedLines > 0 ? parsedLines : 1,
    stakePerLine:
      !isNaN(parsedStakePerLine) && parsedStakePerLine > 0
        ? parsedStakePerLine
        : totalStakeMinor / 100,
    totalStakeMinor,
    totalStakeGhs: totalStakeMinor / 100,
    minWinGhs,
    status: ticket.status,
    adminConfirmed: Boolean(lineData.adminConfirmed),
    wonAmountGhs:
      !isNaN(parsedWonAmount) && parsedWonAmount > 0 ? parsedWonAmount : 0,
    matchedNumbers: coerceNumbers(lineData.matchedNumbers),
    winnerNotified: Boolean(lineData.winnerNotified),
    winnerMessage:
      typeof lineData.winnerMessage === "string"
        ? lineData.winnerMessage
        : null,
    payoutTransferred: Boolean(lineData.payoutTransferred),
    payoutReference:
      typeof lineData.payoutReference === "string"
        ? lineData.payoutReference
        : null,
    createdAt: createdAtDate.toISOString(),
    dateKey: createdAtDate.toISOString().slice(0, 10),
  };
}

export function getGhanaDateKey(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}
