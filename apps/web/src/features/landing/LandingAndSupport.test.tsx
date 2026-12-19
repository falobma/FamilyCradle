import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../lib/i18n";
import { LandingPage } from "./LandingPage";
import { SupportPage } from "../support/SupportPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("LandingPage", () => {
  it("renders the editorial demo reels player, chapter jump chips, and CTAs", () => {
    const onGetStarted = vi.fn();
    const onSignIn = vi.fn();

    const { container } = render(
      <MemoryRouter>
        <LandingPage onGetStarted={onGetStarted} onSignIn={onSignIn} />
      </MemoryRouter>,
    );

    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.getAttribute("src")).toBe(
      "/demo/familycradle-demo-reels-web.mp4",
    );
    expect(video?.getAttribute("poster")).toBe(
      "/demo/familycradle-demo-reels-poster.webp",
    );

    expect(screen.getByRole("button", { name: /Doctor PDF/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /QRIS/i })).toHaveAttribute(
      "href",
      "/support",
    );

    fireEvent.click(
      screen.getAllByRole("button", {
        name: /Start Here|Mulai di Sini/i,
      })[0]!,
    );
    expect(onGetStarted).toHaveBeenCalledTimes(1);
  });
});

describe("SupportPage", () => {
  it("loads QRIS config, displays merchant name, and submits an optional supporter note when signed in", async () => {
    const sampleDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/support-config")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                support: {
                  enabled: true,
                  merchantName: "FamilyCradle Maker",
                  nmid: "ID102026999",
                  qrisImageData: sampleDataUrl,
                  noteEn: null,
                  noteId: null,
                  updatedAt: "2026-12-19T00:00:00.000Z",
                },
              }),
              {
                status: 200,
                headers: { "content-type": "application/json" },
              },
            ),
          );
        }
        if (url.includes("/api/support/notes")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                note: {
                  id: "n-1",
                  senderName: "Keluarga Maya",
                  amountIdr: 50000,
                  message: "Loved the 3 AM dark mode!",
                  createdAt: "2026-12-19T01:00:00.000Z",
                },
              }),
              {
                status: 201,
                headers: { "content-type": "application/json" },
              },
            ),
          );
        }
        return Promise.resolve(new Response("{}", { status: 200 }));
      });

    render(
      <MemoryRouter>
        <SupportPage
          signedIn={true}
          defaultSenderName="Keluarga Maya"
          activeFamilyId="019ac700-0000-7000-8000-000000000811"
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("FamilyCradle Maker")).toBeInTheDocument();
    });
    expect(screen.getByText("NMID: ID102026999")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /Save QRIS Image to Gallery|Simpan Gambar QRIS ke Galeri/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /Leave a thank-you note|Tulis catatan singkat/i,
      }),
    );

    expect(
      screen.getByText(/Attach payment screenshot|Lampirkan bukti transfer/i),
    ).toBeInTheDocument();

    const textarea = screen.getByRole("textbox", {
      name: /Short note|Pesan singkat/i,
    });
    fireEvent.change(textarea, {
      target: { value: "Loved the 3 AM dark mode!" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Send Note|Kirim Catatan/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          /Thank you so much for your kindness|Terima kasih banyak atas kehangatan/i,
        ),
      ).toBeInTheDocument();
    });

    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/api/support/notes"),
      ),
    ).toBe(true);
  });

  it("hides QRIS, thank-you note box, and landing support links when support feature is disabled", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          support: {
            enabled: false,
            merchantName: "FamilyCradle Maker",
            nmid: null,
            qrisImageData: null,
            noteEn: null,
            noteId: null,
            updatedAt: "2026-12-19T00:00:00.000Z",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const { unmount } = render(
      <MemoryRouter>
        <LandingPage
          onGetStarted={vi.fn()}
          onSignIn={vi.fn()}
          supportEnabled={false}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link", { name: /QRIS/i })).toBeNull();
    unmount();

    render(
      <MemoryRouter>
        <SupportPage signedIn={true} defaultSenderName="Keluarga Maya" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/currently disabled|sedang dinonaktifkan/i),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", {
        name: /Leave a thank-you note|Tulis catatan singkat/i,
      }),
    ).toBeNull();
  });
});
