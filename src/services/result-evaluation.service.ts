import { Prisma, TicketStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { formatDbTicket, parseLineJson } from "@/lib/tickets/format-ticket";

function nCr(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  if (r === 0 || r === n) return 1;
  let res = 1;
  for (let i = 1; i <= r; i++) {
    res = (res * (n - i + 1)) / i;
  }
  return Math.round(res);
}

export interface TicketEvaluationOutcome {
  isWinner: boolean;
  matchedNumbers: number[];
  winningCombinations: number;
  payoutGhs: number;
}

export function evaluateTicketAgainstWinningNumbers(params: {
  gameType: string;
  numbers: number[];
  bankerNumber?: number | null;
  stakePerLine: number;
  winningNumbers: number[];
}): TicketEvaluationOutcome {
  const winningSet = new Set(params.winningNumbers.map((n) => Number(n)));
  const rawSelected =
    params.numbers.length > 0
      ? params.numbers
      : params.bankerNumber
      ? [params.bankerNumber]
      : [];
  const selected = Array.from(
    new Set(rawSelected.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 90))
  );

  const matchedNumbers = selected.filter((n) => winningSet.has(n));
  const matchCount = matchedNumbers.length;
  const gt = params.gameType.trim().toLowerCase();
  const stake = Number(params.stakePerLine) || 0;

  if (gt === "banker") {
    const target = params.bankerNumber ?? selected[0];
    const hit = target !== undefined && target !== null && winningSet.has(Number(target));
    return {
      isWinner: hit,
      matchedNumbers: hit ? [Number(target)] : [],
      winningCombinations: hit ? 1 : 0,
      payoutGhs: hit ? Number((stake * 880).toFixed(2)) : 0,
    };
  }

  if (gt === "direct 1") {
    const firstWinning = Number(params.winningNumbers[0]);
    const selectedFirst = selected.length === 1 ? selected[0] : undefined;
    const hit =
      selectedFirst !== undefined &&
      Number.isInteger(firstWinning) &&
      selectedFirst === firstWinning;
    return {
      isWinner: hit,
      matchedNumbers: hit ? [selectedFirst] : [],
      winningCombinations: hit ? 1 : 0,
      payoutGhs: hit ? Number((stake * 44).toFixed(2)) : 0,
    };
  }

  if (gt === "direct 2") {
    const hit = selected.length === 2 && matchCount === 2;
    return {
      isWinner: hit,
      matchedNumbers,
      winningCombinations: hit ? 1 : 0,
      payoutGhs: hit ? Number((stake * 220).toFixed(2)) : 0,
    };
  }

  if (gt === "direct 3") {
    const hit = selected.length === 3 && matchCount === 3;
    return {
      isWinner: hit,
      matchedNumbers,
      winningCombinations: hit ? 1 : 0,
      payoutGhs: hit ? Number((stake * 1800).toFixed(2)) : 0,
    };
  }

  if (gt === "direct 4") {
    const hit = selected.length === 4 && matchCount === 4;
    return {
      isWinner: hit,
      matchedNumbers,
      winningCombinations: hit ? 1 : 0,
      payoutGhs: hit ? Number((stake * 4500).toFixed(2)) : 0,
    };
  }

  if (gt === "direct 5") {
    const hit = selected.length === 5 && matchCount === 5;
    return {
      isWinner: hit,
      matchedNumbers,
      winningCombinations: hit ? 1 : 0,
      payoutGhs: hit ? Number((stake * 38000).toFixed(2)) : 0,
    };
  }

  if (gt === "perm 2") {
    const combos = nCr(matchCount, 2);
    return {
      isWinner: combos > 0,
      matchedNumbers,
      winningCombinations: combos,
      payoutGhs: combos > 0 ? Number((combos * stake * 220).toFixed(2)) : 0,
    };
  }

  if (gt === "perm 3") {
    const combos = nCr(matchCount, 3);
    return {
      isWinner: combos > 0,
      matchedNumbers,
      winningCombinations: combos,
      payoutGhs: combos > 0 ? Number((combos * stake * 1800).toFixed(2)) : 0,
    };
  }

  const fallbackHit = matchCount >= 2;
  return {
    isWinner: fallbackHit,
    matchedNumbers,
    winningCombinations: fallbackHit ? 1 : 0,
    payoutGhs: fallbackHit ? Number((stake * 220).toFixed(2)) : 0,
  };
}

export interface EvaluatedWinnerSummary {
  ticketId: string;
  bookingCode: string;
  customerPhone: string;
  momoPhone: string | null;
  momoProvider: string | null;
  gameType: string;
  numbers: number[];
  matchedNumbers: number[];
  wonAmountGhs: number;
  payoutTransferred: boolean;
}

export class ResultEvaluationService {
  static async evaluateDrawResults(params: {
    drawName: string;
    date: string;
    winningNumbers: Array<number | string>;
  }): Promise<{
    totalEvaluated: number;
    winnersCount: number;
    totalWinGhs: number;
    winners: EvaluatedWinnerSummary[];
  }> {
    const parsedWinning = params.winningNumbers
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 90);

    if (parsedWinning.length !== 5) {
      return { totalEvaluated: 0, winnersCount: 0, totalWinGhs: 0, winners: [] };
    }

    const start = new Date(`${params.date}T00:00:00.000Z`);
    const end = new Date(`${params.date}T23:59:59.999Z`);

    const candidateTickets = await prisma.ticket.findMany({
      where: {
        status: {
          notIn: [TicketStatus.CANCELLED, TicketStatus.REFUNDED],
        },
        OR: [
          { createdAt: { gte: start, lte: end } },
          { draw: { drawNumber: { startsWith: `${params.date}-` } } },
        ],
      },
      include: {
        lines: true,
        draw: true,
        user: {
          select: {
            phoneNumber: true,
            profile: { select: { fullName: true } },
          },
        },
      },
    });

    const targetDrawLower = params.drawName.trim().toLowerCase();
    let totalEvaluated = 0;
    let totalWinGhs = 0;
    const winners: EvaluatedWinnerSummary[] = [];

    for (const rawTicket of candidateTickets) {
      const formatted = formatDbTicket(rawTicket);
      if (formatted.drawName.trim().toLowerCase() !== targetDrawLower) {
        continue;
      }

      totalEvaluated += 1;

      const outcome = evaluateTicketAgainstWinningNumbers({
        gameType: formatted.gameType,
        numbers: formatted.numbers,
        bankerNumber: formatted.bankerNumber,
        stakePerLine: formatted.stakePerLine,
        winningNumbers: parsedWinning,
      });

      const nextStatus = outcome.isWinner
        ? TicketStatus.WON
        : TicketStatus.LOST;

      await prisma.ticket.update({
        where: { id: rawTicket.id },
        data: { status: nextStatus },
      });

      if (rawTicket.lines.length > 0) {
        const line = rawTicket.lines[0];
        const existingJson = parseLineJson(line.numbers);

        await prisma.ticketLine.update({
          where: { id: line.id },
          data: {
            numbers: {
              ...existingJson,
              wonAmountGhs: outcome.payoutGhs,
              matchedNumbers: outcome.matchedNumbers,
              drawWinningNumbers: parsedWinning,
              evaluatedAt: new Date().toISOString(),
            } as Prisma.InputJsonValue,
          },
        });
      }

      if (outcome.isWinner) {
        totalWinGhs += outcome.payoutGhs;
        winners.push({
          ticketId: formatted.id,
          bookingCode: formatted.bookingCode,
          customerPhone: formatted.customerPhone,
          momoPhone: formatted.momoPhone,
          momoProvider: formatted.momoProvider,
          gameType: formatted.gameType,
          numbers: formatted.numbers,
          matchedNumbers: outcome.matchedNumbers,
          wonAmountGhs: outcome.payoutGhs,
          payoutTransferred: formatted.payoutTransferred,
        });

        await prisma.auditLog.create({
          data: {
            action: "WINNER_DETECTED",
            entity: "Ticket",
            entityId: formatted.id,
            payload: {
              bookingCode: formatted.bookingCode,
              drawName: formatted.drawName,
              date: params.date,
              matchedNumbers: outcome.matchedNumbers,
              wonAmountGhs: outcome.payoutGhs,
            } as Prisma.InputJsonValue,
          },
        });
      }
    }

    return {
      totalEvaluated,
      winnersCount: winners.length,
      totalWinGhs: Number(totalWinGhs.toFixed(2)),
      winners,
    };
  }
}
