import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getLocalLogs } from "@/infrastructure/tauri/commands";
import type {
  UserDeletionProgress,
  UserDeletionProgressStep,
} from "./UserDeletionProgressDialog";
import { UserDeletionProgressDialog } from "./UserDeletionProgressDialog";

vi.mock("@/infrastructure/tauri/commands", () => ({
  getLocalLogs: vi.fn(),
}));

const originalScrollToDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollTo",
);
const originalClientHeightDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "clientHeight",
);
const originalScrollHeightDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollHeight",
);

const steps: UserDeletionProgressStep[] = [
  {
    id: "sessions-open",
    title: "Sessões abertas",
    description: "8 sessões identificadas.",
    status: "complete",
  },
  ...Array.from({ length: 5 }, (_, index) => ({
    id: `session-${index + 1}`,
    title: `Encerrar sessão ${index + 1}`,
    description: "Sessão Oracle.",
    status:
      index < 2
        ? ("complete" as const)
        : index === 2
          ? ("active" as const)
          : ("pending" as const),
  })),
  {
    id: "drop-user",
    title: "Excluir usuário",
    description: "Remover o usuário Oracle.",
    status: "pending",
  },
];

const progressBeforeMidpoint: UserDeletionProgress = {
  username: "TESTE_SIAC",
  status: "running",
  steps,
};

const progressAfterMidpoint: UserDeletionProgress = {
  ...progressBeforeMidpoint,
  steps: steps.map((step): UserDeletionProgressStep => {
    if (step.id === "session-3" || step.id === "session-4") {
      return { ...step, status: "complete" };
    }
    if (step.id === "session-5") {
      return { ...step, status: "active" };
    }
    return step;
  }),
};

function createRect(top: number, bottom: number): DOMRect {
  return {
    x: 0,
    y: top,
    top,
    right: 640,
    bottom,
    left: 0,
    width: 640,
    height: bottom - top,
    toJSON: () => ({}),
  };
}

function renderProgressDialog(
  progress: UserDeletionProgress,
  stepRects: Record<string, DOMRect> = {},
) {
  const scrollTo = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value: scrollTo,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() {
      return this.hasAttribute("data-timeline-scroll") ? 200 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get() {
      return this.hasAttribute("data-timeline-scroll") ? 1000 : 0;
    },
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.hasAttribute("data-timeline-scroll")) {
        return createRect(100, 300);
      }
      return stepRects[this.dataset.timelineStep ?? ""] ?? createRect(120, 180);
    },
  );

  const view = render(
    <UserDeletionProgressDialog
      canCancel
      onCancel={vi.fn()}
      onClose={vi.fn()}
      progress={progress}
    />,
  );

  return { ...view, scrollTo };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const [property, descriptor] of [
    ["scrollTo", originalScrollToDescriptor],
    ["clientHeight", originalClientHeightDescriptor],
    ["scrollHeight", originalScrollHeightDescriptor],
  ] as const) {
    if (descriptor) {
      Object.defineProperty(HTMLElement.prototype, property, descriptor);
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, property);
    }
  }
});

describe("UserDeletionProgressDialog local logs", () => {
  const failedProgress: UserDeletionProgress = {
    username: "SIAC_DBMANAGER",
    status: "failed",
    steps: [
      {
        id: "sessions",
        title: "Sessões abertas",
        description: "Nenhuma sessão ativa precisa ser encerrada.",
        status: "complete",
      },
      {
        id: "drop-user",
        title: "Excluir usuário SIAC_DBMANAGER",
        description: "Remover o usuário Oracle e os objetos associados.",
        status: "failed",
        errorMessage:
          "Não foi possível excluir o usuário Oracle. Consulte os logs locais.",
      },
    ],
  };

  it("does not render the log button when there is no error message", () => {
    renderProgressDialog(progressBeforeMidpoint);

    expect(
      screen.queryByRole("button", { name: "Visualizar log" }),
    ).not.toBeInTheDocument();
  });

  it("shows the log button below the red error message and opens the log dialog", async () => {
    const user = userEvent.setup();
    vi.mocked(getLocalLogs).mockResolvedValueOnce({ files: [] });
    renderProgressDialog(failedProgress);

    const errorMessage = screen.getByText(
      "Não foi possível excluir o usuário Oracle. Consulte os logs locais.",
    );
    const logButton = screen.getByRole("button", {
      name: "Visualizar log",
    });
    expect(errorMessage.parentElement).toContainElement(logButton);
    expect(errorMessage.compareDocumentPosition(logButton)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );

    await user.click(logButton);

    expect(
      await screen.findByRole("dialog", { name: "Logs locais" }),
    ).toBeInTheDocument();
    expect(getLocalLogs).toHaveBeenCalledOnce();
  });
});

describe("UserDeletionProgressDialog timeline", () => {
  it("keeps the active step centered before halfway through the queue", () => {
    const { scrollTo } = renderProgressDialog(progressBeforeMidpoint, {
      "session-3": createRect(250, 310),
    });

    const timeline = screen.getByRole("list", {
      name: "Etapas da exclusão",
    });
    expect(timeline).toHaveAttribute("data-timeline-scroll");
    expect(timeline).toHaveClass("timeline-scrollbar");
    expect(scrollTo).toHaveBeenCalledWith({ top: 80, behavior: "smooth" });
  });

  it("scrolls to the end after more than half of the queue is complete", () => {
    const { rerender, scrollTo } = renderProgressDialog(
      progressBeforeMidpoint,
      { "session-3": createRect(250, 310) },
    );
    scrollTo.mockClear();

    rerender(
      <UserDeletionProgressDialog
        canCancel
        onCancel={vi.fn()}
        onClose={vi.fn()}
        progress={progressAfterMidpoint}
      />,
    );

    expect(scrollTo).toHaveBeenCalledWith({ top: 800, behavior: "smooth" });
  });

  it("does not scroll while the active step is already centered", () => {
    const { scrollTo } = renderProgressDialog(progressBeforeMidpoint, {
      "session-3": createRect(170, 230),
    });

    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe("UserDeletionProgressDialog shredder animation", () => {
  const activeDropProgress: UserDeletionProgress = {
    username: "SIAC_DBMANAGER",
    status: "running",
    steps: [
      {
        id: "sessions",
        title: "Sessões abertas",
        description: "Nenhuma sessão ativa precisa ser encerrada.",
        status: "complete",
      },
      {
        id: "drop-user",
        title: "Excluir usuário SIAC_DBMANAGER",
        description: "Remover o usuário Oracle e os objetos associados.",
        status: "active",
      },
    ],
  };

  it("shows the shredder animation while waiting for the drop user response", () => {
    renderProgressDialog(activeDropProgress);

    const animation = screen.getByTestId(
      "user-deletion-shredder-animation",
    );
    const timeline = screen.getByRole("list", {
      name: "Etapas da exclusão",
    });
    expect(animation).toBeInTheDocument();
    expect(animation).toHaveAttribute("aria-hidden", "true");
    expect(timeline.compareDocumentPosition(animation)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(
      screen.getByText(/Aguardando o Oracle concluir o DROP USER/),
    ).toBeInTheDocument();
  });

  it("hides the shredder animation outside the drop user wait", () => {
    renderProgressDialog(progressBeforeMidpoint);

    expect(
      screen.queryByTestId("user-deletion-shredder-animation"),
    ).not.toBeInTheDocument();
  });
});
