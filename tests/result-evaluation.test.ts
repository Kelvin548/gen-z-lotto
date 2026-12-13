import {
  evaluateTicketAgainstWinningNumbers,
  ResultEvaluationService,
} from "@/services/result-evaluation.service";
import { formatDbTicket } from "@/lib/tickets/format-ticket";
import { mapMomoProviderToTransferBankCode } from "@/lib/payments/paystack";
import { prisma } from "@/lib/db/prisma";

jest.mock("@/lib/db/prisma", () => ({
  prisma: {
    ticket: {
      findMany: jest.fn(),
      update: jest.fn(),
    },
    ticketLine: {
      update: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
    },
  },
}));

describe("Ticket formatting & result evaluation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("formatDbTicket coerces Paystack string metadata numbers and minWin", () => {
    const formatted = formatDbTicket({
      id: "t1",
      ticketNumber: "REF-1",
      bookingCode: "BK-3489BA",
      userId: "u1",
      totalStakeMinor: 160,
      potentialPayout: null,
      status: "ACTIVE",
      createdAt: "2026-12-07T11:59:49.000Z",
      draw: { drawNumber: "2026-12-07-nla-vag-monday" },
      user: { phoneNumber: "+233242760138", profile: { fullName: "Player" } },
      lines: [
        {
          id: "l1",
          numbers: {
            numbers: ["7", "8"],
            drawName: "NLA VAG Monday",
            gameType: "Direct 2",
            lines: "1",
            stakePerLine: "2",
            minWin: "440",
            momoPhone: "0242760138",
            momoProvider: "MTN",
            adminConfirmed: false,
          },
        },
      ],
    });

    expect(formatted.numbers).toEqual([7, 8]);
    expect(formatted.minWinGhs).toBe(440);
    expect(formatted.stakePerLine).toBe(2);
    expect(formatted.lines).toBe(1);
    expect(formatted.totalStakeGhs).toBe(1.6);
  });

  test("evaluateTicketAgainstWinningNumbers handles Direct 1, Direct 2, Banker, Perm 2, Perm 3", () => {
    const winningNumbers = [7, 8, 25, 44, 71];

    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Direct 2",
        numbers: [7, 8],
        stakePerLine: 2,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7, 8],
      winningCombinations: 1,
      payoutGhs: 440,
    });

    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Direct 2",
        numbers: [7, 19],
        stakePerLine: 2,
        winningNumbers,
      }).isWinner
    ).toBe(false);

    // Direct 1 wins GH₵44 per GH₵1 ONLY when matching the FIRST winning number
    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Direct 1",
        numbers: [7],
        stakePerLine: 5,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7],
      winningCombinations: 1,
      payoutGhs: 220,
    });

    // Direct 1 does NOT win when matching a non-first winning number
    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Direct 1",
        numbers: [44],
        stakePerLine: 5,
        winningNumbers,
      })
    ).toEqual({
      isWinner: false,
      matchedNumbers: [],
      winningCombinations: 0,
      payoutGhs: 0,
    });

    // Direct 3, Direct 4, Direct 5 official payouts (GH₵1 stake)
    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Direct 3",
        numbers: [7, 25, 71],
        stakePerLine: 1,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7, 25, 71],
      winningCombinations: 1,
      payoutGhs: 1800,
    });

    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Direct 4",
        numbers: [7, 8, 25, 44],
        stakePerLine: 1,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7, 8, 25, 44],
      winningCombinations: 1,
      payoutGhs: 4500,
    });

    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Direct 5",
        numbers: [7, 8, 25, 44, 71],
        stakePerLine: 1,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7, 8, 25, 44, 71],
      winningCombinations: 1,
      payoutGhs: 38000,
    });

    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Banker",
        numbers: [25],
        bankerNumber: 25,
        stakePerLine: 1,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [25],
      winningCombinations: 1,
      payoutGhs: 880,
    });

    // Perm 2: 2->220, 3->660, 4->1320, 5->2200 (for GH₵1 stake)
    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Perm 2",
        numbers: [7, 8, 25, 90],
        stakePerLine: 2,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7, 8, 25],
      winningCombinations: 3,
      payoutGhs: 1320,
    });

    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Perm 2",
        numbers: [7, 8, 25, 44, 71],
        stakePerLine: 1,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7, 8, 25, 44, 71],
      winningCombinations: 10,
      payoutGhs: 2200,
    });

    // Perm 3: 3->1800, 4->7200, 5->18000 (for GH₵1 stake)
    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Perm 3",
        numbers: [7, 25, 71, 90],
        stakePerLine: 1,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7, 25, 71],
      winningCombinations: 1,
      payoutGhs: 1800,
    });

    expect(
      evaluateTicketAgainstWinningNumbers({
        gameType: "Perm 3",
        numbers: [7, 8, 25, 44, 71],
        stakePerLine: 1,
        winningNumbers,
      })
    ).toEqual({
      isWinner: true,
      matchedNumbers: [7, 8, 25, 44, 71],
      winningCombinations: 10,
      payoutGhs: 18000,
    });
  });

  test("ResultEvaluationService evaluates only matching drawName tickets and marks winners", async () => {
    (prisma.ticket.findMany as jest.Mock).mockResolvedValue([
      {
        id: "win-1",
        ticketNumber: "REF-W1",
        bookingCode: "BK-WIN111",
        userId: "u1",
        totalStakeMinor: 160,
        potentialPayout: BigInt(44000),
        status: "ACTIVE",
        createdAt: new Date("2026-12-08T10:00:00.000Z"),
        draw: { drawNumber: "2026-12-08-lucky-tuesday" },
        user: { phoneNumber: "+233242760138", profile: { fullName: "Winner" } },
        lines: [
          {
            id: "line-1",
            numbers: {
              numbers: [7, 8],
              drawName: "Lucky Tuesday",
              gameType: "Direct 2",
              lines: 1,
              stakePerLine: 2,
              minWin: 440,
            },
          },
        ],
      },
      {
        id: "other-draw",
        ticketNumber: "REF-O1",
        bookingCode: "BK-OTH222",
        userId: "u2",
        totalStakeMinor: 160,
        potentialPayout: null,
        status: "ACTIVE",
        createdAt: new Date("2026-12-08T10:00:00.000Z"),
        draw: { drawNumber: "2026-12-08-moon-rush-tuesday" },
        user: { phoneNumber: "+233559108801", profile: null },
        lines: [
          {
            id: "line-2",
            numbers: {
              numbers: [7, 8],
              drawName: "Moon Rush Tuesday",
              gameType: "Direct 2",
              lines: 1,
              stakePerLine: 2,
            },
          },
        ],
      },
    ]);

    const summary = await ResultEvaluationService.evaluateDrawResults({
      drawName: "Lucky Tuesday",
      date: "2026-12-08",
      winningNumbers: ["07", "08", "15", "30", "62"],
    });

    expect(summary.totalEvaluated).toBe(1);
    expect(summary.winnersCount).toBe(1);
    expect(summary.totalWinGhs).toBe(440);
    expect(summary.winners[0]).toMatchObject({
      bookingCode: "BK-WIN111",
      matchedNumbers: [7, 8],
      wonAmountGhs: 440,
    });
    expect(prisma.ticket.update).toHaveBeenCalledTimes(1);
    expect(prisma.ticketLine.update).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
  });

  test("mapMomoProviderToTransferBankCode maps Ghana networks cleanly", () => {
    expect(mapMomoProviderToTransferBankCode("MTN")).toBe("MTN");
    expect(mapMomoProviderToTransferBankCode("Telecel")).toBe("VOD");
    expect(mapMomoProviderToTransferBankCode("AT")).toBe("ATL");
  });
});
