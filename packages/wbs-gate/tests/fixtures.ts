import type { GradeRecord } from "../src/grading";
import type { Sources, Tree, TreeNode } from "../src/tree";

/** The invented lending service from the brief, grown to pass every check. */
export function lendingSources(): Sources {
  return {
    sources: [
      {
        from: "Proposal, section 2.1",
        id: "SRC-1",
        text: "Members can borrow a book without staff help.",
      },
      {
        from: "Proposal, section 2.3",
        id: "SRC-2",
        text: "Staff can see which books are overdue.",
      },
    ],
  };
}

const measure = {
  value_measure: {
    measure: "Loans completed without staff",
    read_on: "90 days after release",
    target: "70 percent",
    today: "0 percent",
  },
  adoption_measure: {
    measure: "Members who used self-service at least once",
    read_on: "90 days after release",
    target: "50 percent",
  },
};

/** A tree that passes A1 to A12. */
export function lendingTree(): Tree {
  const nodes: TreeNode[] = [
    {
      ...structuredClone(measure),
      covers: ["SRC-1"],
      id: "E-1",
      non_goals: ["Buying new books"],
      outcome: "A member can find, borrow and return a book alone.",
      parent: null,
      title: "Members borrow books without staff help",
      type: "epic",
    },
    {
      covers: ["SRC-1"],
      depends_on: [],
      id: "F-1",
      non_goals: ["Reservations"],
      outcome: "A member can borrow a book at a kiosk.",
      parent: "E-1",
      title: "Self-service loan",
      type: "feature",
    },
    {
      id: "S-1",
      outcome: "A member sees the loan confirmed with its return date.",
      parent: "F-1",
      pipeline: "pull-request",
      size: "M",
      title: "Scan a member card and a book to start a loan",
      type: "story",
    },
    {
      id: "S-2",
      outcome: "A member gets a receipt with the return date.",
      parent: "F-1",
      pipeline: "pull-request",
      size: "S",
      title: "Print a loan receipt",
      type: "story",
      depends_on: ["S-1"],
    },
    {
      id: "T-1",
      outcome: "The service can store and read a loan.",
      parent: "F-1",
      pipeline: "pull-request",
      size: "S",
      title: "Provide a loans table with a due date",
      type: "task",
    },
    {
      covers: ["SRC-1"],
      id: "F-2",
      non_goals: ["Paying fines"],
      outcome: "A member can return a book at a drop box.",
      parent: "E-1",
      title: "Self-service return",
      type: "feature",
    },
    {
      id: "S-3",
      outcome: "A member sees the loan closed after dropping the book.",
      parent: "F-2",
      pipeline: "pull-request",
      size: "M",
      title: "Close a loan when the book is dropped",
      type: "story",
    },
    {
      id: "S-4",
      outcome: "A member gets an email that the return was received.",
      parent: "F-2",
      pipeline: "pull-request",
      size: "S",
      title: "Email a return receipt",
      type: "story",
    },
    {
      ...structuredClone(measure),
      covers: ["SRC-2"],
      id: "E-2",
      non_goals: ["Collecting fines"],
      outcome: "Staff can act on overdue books each morning.",
      parent: null,
      title: "Staff follow up overdue books",
      type: "epic",
    },
    {
      covers: ["SRC-2"],
      id: "F-3",
      non_goals: ["Letters by post"],
      outcome: "Staff can see every overdue loan in one list.",
      parent: "E-2",
      title: "Overdue list",
      type: "feature",
    },
    {
      id: "S-5",
      outcome: "Staff see overdue loans sorted by days late.",
      parent: "F-3",
      pipeline: "pull-request",
      size: "M",
      title: "Show overdue loans by days late",
      type: "story",
    },
    {
      id: "S-6",
      outcome: "Staff can filter the overdue list by branch.",
      parent: "F-3",
      pipeline: "pull-request",
      size: "S",
      title: "Filter the overdue list by branch",
      type: "story",
    },
    {
      covers: ["SRC-2"],
      id: "F-4",
      non_goals: ["Text messages"],
      outcome: "Members get a reminder before a book is due.",
      parent: "E-2",
      title: "Due date reminders",
      type: "feature",
    },
    {
      id: "S-7",
      outcome: "A member gets an email two days before the due date.",
      parent: "F-4",
      pipeline: "pull-request",
      size: "M",
      title: "Email a reminder before the due date",
      type: "story",
    },
    {
      id: "T-2",
      outcome: "Reminders are sent once a day at a fixed time.",
      parent: "F-4",
      pipeline: "fleet",
      size: "S",
      title: "Schedule the daily reminder job",
      type: "task",
    },
  ];
  return { delivery: "Example lending service", nodes, version: 1 };
}

/** A grade record with defaults for the fields a test does not care about. */
export function grade(over: Partial<GradeRecord>): GradeRecord {
  return {
    criterion: "B1",
    grader: "g1",
    group: "F-1",
    model: "model-b",
    node: "S-1",
    quote: "Scan a member card and a book to start a loan",
    reason: "The children deliver the loan.",
    round: 1,
    run: "2026-12-12T10:00:00Z",
    score: 3,
    ...over,
  };
}

/** Three graders giving the same score on every criterion of one group. */
export function allScores(
  group: string,
  score: GradeRecord["score"],
  criteria = ["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"],
): GradeRecord[] {
  return ["g1", "g2", "g3"].flatMap((grader) =>
    criteria.map((criterion) =>
      grade({
        criterion: criterion as GradeRecord["criterion"],
        fix: score <= 1 ? "Split it." : undefined,
        grader,
        group,
        score,
      }),
    ),
  );
}
