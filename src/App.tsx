import { useMemo, useState } from "react";
import Studio from "./Studio";
import { readDesignResult, type ApiDesign } from "./designGuard";
import { designFailureNotice, designStepForStage, diagnosticNotice, progressLabel, readDesignPayload, withElapsed } from "./designResponse";
import { colorsForMaterial, MATERIAL_MAP, materialsForRecipe } from "./engine/materials";
import type { ColorSpec, MaterialId } from "./engine/types";
import { errorText, textOf } from "./text";

const STARTERS = [
  { label: "Case Insert", prompt: "a drop-in divided tray for a fishing case" },
  { label: "Rod Tube Mount", prompt: "a clamp that holds a fly rod tube to a roof rack" },
  { label: "Car Rack", prompt: "a low cargo rack for a small SUV roof" },
  { label: "Ti Windscreen", prompt: "a fold-flat titanium windscreen for a backpacking stove" },
  { label: "Pot Stand", prompt: "a packable stand that holds a camp pot over a stove" },
  { label: "Camp Drawer", prompt: "a single camp kitchen drawer box" },
  { label: "Custom Cooler", prompt: "a hard cooler sized for a weekend of food and ice" },
  { label: "Handlebar Mount", prompt: "a handlebar mount for a small bike light" },
  { label: "Frame Bag", prompt: "a bike frame bag with a roll-top" },
  { label: "Pack Insert", prompt: "a removable insert that organizes a hiking pack" },
];

function formatWeight(grams: number): string {
  return grams >= 1000 ? (grams / 1000).toFixed(2) + " kg" : Math.round(grams) + " g";
}

function formatDims(dims: { length: number; width: number; height: number }): string {
  return Math.round(dims.length) + " × " + Math.round(dims.width) + " × " + Math.round(dims.height) + " mm";
}

async function readPayload(response: Response): Promise<unknown> {
  const raw = await response.text();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch {
      // Fall through to the raw text.
    }
  }
  const trimmed = raw.trim();
  return trimmed ? { error: trimmed.slice(0, 240) } : {};
}

function isFailurePayload(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const record = payload as Record<string, unknown>;
  return "error" in record && !("recipe" in record) && !record.jobId;
}

async function waitForJob(jobId: string): Promise<unknown> {
  const deadline = Date.now() + 300000;
  while (Date.now() < deadline) {
    const startedAt = performance.now();
    const response = await fetch("/api/design", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ jobId }),
    });
    const payload = (await readDesignPayload(response)) as { status?: string; result?: unknown };
    const elapsedMs = performance.now() - startedAt;
    if (!response.ok || isFailurePayload(payload)) {
      throw new Error(
        designFailureNotice(
          payload,
          "The design server returned HTTP " + response.status + " without a design result.",
          errorText,
          elapsedMs,
        ),
      );
    }
    if (payload.status === "done" && payload.result) return payload.result;
    if (payload.status !== "pending") {
      throw new Error("The design server returned a response that was not a design result.");
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("The design request timed out.");
}

export default function App() {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTone, setNoticeTone] = useState<"note" | "error">("note");
  const [designStep, setDesignStep] = useState(0);
  const [designProgress, setDesignProgress] = useState("");
  const [design, setDesign] = useState<ApiDesign | null>(null);
  const [quantity, setQuantity] = useState<1 | 5 | 25>(1);
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [partEdit, setPartEdit] = useState("");
  const [showFiles, setShowFiles] = useState(false);
  const [orderMessage, setOrderMessage] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [history, setHistory] = useState<{ text: string; design: ApiDesign; quantity: 1 | 5 | 25 }[]>([]);

  const recipe = design?.recipe ?? null;
  const selectedName = useMemo(() => {
    if (!design || !selectedPart) return "";
    return design.mesh.parts.find((part) => part.id === selectedPart)?.name ?? selectedPart;
  }, [design, selectedPart]);

  const applyDesign = (payload: unknown): boolean => {
    const parsed = readDesignResult(payload);
    if (!parsed.ok) {
      setNoticeTone("error");
      setNotice(parsed.error);
      return false;
    }
    setDesign(parsed.design);
    setSelectedPart(null);
    setPartEdit("");
    setFollowUp("");
    setShowFiles(false);
    setOrderMessage("");
    if (parsed.design.manufacturing.closestNote) {
      setNoticeTone("note");
      setNotice(parsed.design.manufacturing.closestNote);
    } else setNotice("");
    return true;
  };

  const runDesign = async (text = prompt) => {
    const request = text.trim();
    if (!request || busy) return;
    setPrompt(request);
    setBusy(true);
    setNotice("");
    setDesignStep(0);
    setDesignProgress("Reading your idea");
    const startedAt = performance.now();
    try {
      const response = await fetch("/api/design", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
        body: JSON.stringify({ prompt: request, quantity }),
      });
      const started = (await readDesignPayload(response, (update) => {
        setDesignStep(designStepForStage(update.stage));
        setDesignProgress(progressLabel(update));
      })) as { jobId?: string };
      const elapsedMs = performance.now() - startedAt;
      if (!response.ok || isFailurePayload(started)) {
        setNoticeTone("error");
        setNotice(
          designFailureNotice(
            started,
            "The design server returned HTTP " + response.status + " without a design result.",
            errorText,
            elapsedMs,
          ),
        );
        return;
      }
      if (started.jobId) {
        if (applyDesign(await waitForJob(started.jobId))) setHistory([]);
        return;
      }
      if (applyDesign(started)) setHistory([]);
    } catch (error) {
      setNoticeTone("error");
      setNotice(
        withElapsed(
          textOf(error instanceof Error ? error.message : error, "Could not reach the design server."),
          performance.now() - startedAt,
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const runDiagnostic = async (kind: "ping" | "geometry" | "claude" | "slow", seconds?: number) => {
    if (busy) return;
    setBusy(true);
    setNotice("");
    setNoticeTone("note");
    const startedAt = performance.now();
    try {
      const response = await fetch("/api/design", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
        body: JSON.stringify(seconds ? { diagnostic: kind, seconds } : { diagnostic: kind }),
      });
      const payload = await readDesignPayload(response);
      const failed = !payload || typeof payload !== "object" || (payload as { ok?: unknown }).ok !== true;
      setNoticeTone(failed ? "error" : "note");
      setNotice(diagnosticNotice(payload, performance.now() - startedAt));
    } catch (error) {
      setNoticeTone("error");
      setNotice(
        withElapsed(
          textOf(error instanceof Error ? error.message : error, "Could not reach the design server."),
          performance.now() - startedAt,
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const showDiag = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("diag") === "1";

  const rebuild = async (next: { material?: MaterialId; color?: ColorSpec; quantity?: 1 | 5 | 25 }) => {
    if (!design) return;
    const qty = next.quantity ?? quantity;
    setBusy(true);
    try {
      const response = await fetch("/api/rebuild", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipe: design.recipe,
          material: next.material,
          color: next.color,
          quantity: qty,
        }),
      });
      const payload = await readPayload(response);
      if (!response.ok) {
        setNoticeTone("error");
        setNotice(errorText(payload, "The design server returned HTTP " + response.status + " without a design result."));
        return;
      }
      const parsed = readDesignResult(payload);
      if (!parsed.ok) {
        setNoticeTone("error");
        setNotice(parsed.error);
        return;
      }
      setDesign(parsed.design);
      setQuantity(qty);
      if (parsed.design.manufacturing.closestNote) {
        setNoticeTone("note");
        setNotice(parsed.design.manufacturing.closestNote);
      } else setNotice("");
    } catch {
      setNoticeTone("error");
      setNotice("Could not update that option.");
    } finally {
      setBusy(false);
    }
  };

  const applyRevision = async (instruction: string, part?: { id: string; name: string }) => {
    if (!design || !instruction.trim() || busy) return;
    const previous = design;
    const previousQuantity = quantity;
    setBusy(true);
    setNotice("");
    setDesignStep(0);
    setDesignProgress("Reading your idea");
    const startedAt = performance.now();
    try {
      const response = await fetch("/api/revise", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
        body: JSON.stringify({
          recipe: design.recipe,
          partId: part?.id,
          partName: part?.name,
          instruction: instruction.trim(),
          quantity,
        }),
      });
      const started = (await readDesignPayload(response, (update) => {
        setDesignStep(designStepForStage(update.stage));
        setDesignProgress(progressLabel(update));
      })) as { jobId?: string };
      const elapsedMs = performance.now() - startedAt;
      if (!response.ok || isFailurePayload(started)) {
        setNoticeTone("error");
        setNotice(
          designFailureNotice(
            started,
            "The design server returned HTTP " + response.status + " without a design result.",
            errorText,
            elapsedMs,
          ),
        );
        return;
      }
      const revised = started.jobId ? await waitForJob(started.jobId) : started;
      if (!applyDesign(revised)) return;
      setHistory((items) => [...items, { text: instruction.trim(), design: previous, quantity: previousQuantity }].slice(-8));
    } catch (error) {
      setNoticeTone("error");
      setNotice(
        withElapsed(
          textOf(error instanceof Error ? error.message : error, "Could not apply that change."),
          performance.now() - startedAt,
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const applyPartEdit = async () => {
    if (!selectedPart) return;
    await applyRevision(partEdit, { id: selectedPart, name: selectedName });
  };

  const applyFollowUp = async () => {
    await applyRevision(followUp);
  };

  const undoRevision = () => {
    const previous = history[history.length - 1];
    if (!previous || busy) return;
    setHistory((items) => items.slice(0, -1));
    setDesign(previous.design);
    setQuantity(previous.quantity);
    setSelectedPart(null);
    setPartEdit("");
    setFollowUp("");
    setNotice("");
  };

  const startNewDesign = () => {
    if (busy) return;
    setDesign(null);
    setHistory([]);
    setFollowUp("");
    setSelectedPart(null);
    setPartEdit("");
    setShowFiles(false);
    setOrderMessage("");
    setNotice("");
    setPrompt("");
  };

  const placeOrder = async () => {
    if (!design) return;
    const response = await fetch("/api/order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: design.recipe.title, total: design.quote.total }),
    });
    const payload = (await readPayload(response)) as { message?: unknown };
    setOrderMessage(textOf(payload.message, "Order confirmed."));
  };

  const downloadFile = () => {
    if (!design) return;
    const blob = new Blob([design.fileText], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = design.fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const materials = recipe ? materialsForRecipe(recipe) : [];
  const colors = recipe ? colorsForMaterial(recipe.material) : [];
  const aboutBullets = recipe && design
    ? [
        textOf(recipe.howItWorks),
        textOf(recipe.durability),
        "Weighs about " + formatWeight(design.weightGrams) + " and measures " + formatDims(design.dimensionsMm) + ".",
        ...recipe.highlights.map((item) => textOf(item)),
        ...recipe.features.map((item) => textOf(item)),
      ].filter(Boolean).slice(0, 5)
    : [];

  return (
    <div className="ff-shell">
      <header className="ff-topbar">
        <div className="ff-brand">
          <strong>Fieldform</strong>
          <span>Custom outdoor gear, made to order</span>
        </div>
      </header>

      <section>
        <div className="ff-prompt-bar">
          <input
            className="ff-prompt-input"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void runDesign();
              }
            }}
            placeholder="Describe the gear you imagine, in your own words..."
          />
          <button className="ff-design-btn" type="button" onClick={() => void runDesign()} disabled={busy}>
            {busy ? "Designing…" : "Design"}
          </button>
        </div>
        {textOf(notice) && (
          <div className={noticeTone === "error" ? "ff-notice" : "ff-note"} role={noticeTone === "error" ? "alert" : "status"}>
            {textOf(notice)}
          </div>
        )}
        <div className="ff-starters">
          {STARTERS.map((starter) => (
            <button
              key={starter.label}
              type="button"
              className="ff-chip"
              onClick={() => setPrompt(starter.prompt)}
            >
              {starter.label}
            </button>
          ))}
        </div>
        {showDiag && (
          <div className="ff-diag">
            <button type="button" className="ff-chip" disabled={busy} onClick={() => void runDiagnostic("ping")}>
              Ping
            </button>
            <button type="button" className="ff-chip" disabled={busy} onClick={() => void runDiagnostic("geometry")}>
              Geometry
            </button>
            <button type="button" className="ff-chip" disabled={busy} onClick={() => void runDiagnostic("claude")}>
              Claude
            </button>
            <button type="button" className="ff-chip" disabled={busy} onClick={() => void runDiagnostic("slow")}>
              Slow
            </button>
            <button type="button" className="ff-chip" disabled={busy} onClick={() => void runDiagnostic("slow", 90)}>
              Slow 90
            </button>
            <button type="button" className="ff-chip" disabled={busy} onClick={() => void runDiagnostic("slow", 150)}>
              Slow 150
            </button>
          </div>
        )}
      </section>

      {!design && (
        <div className="ff-stage-col" style={{ marginTop: 24 }}>
          <Studio mesh={null} recipe={null} selectedPart={null} onSelectPart={() => undefined} designing={busy} designStep={designStep} designProgress={designProgress} />
        </div>
      )}

      {design && recipe && (
        <main className="ff-studio">
          <div className="ff-stage-col">
            <Studio mesh={design.mesh} recipe={recipe} selectedPart={selectedPart} onSelectPart={setSelectedPart} designing={busy} designStep={designStep} designProgress={designProgress} />
            <div className="ff-follow-bar">
              <div className="ff-follow-head">
                <strong>Change this design</strong>
                <div className="ff-follow-actions">
                  <button className="ff-link" type="button" onClick={undoRevision} disabled={busy || history.length === 0}>
                    Undo
                  </button>
                  <button className="ff-link" type="button" onClick={startNewDesign} disabled={busy}>
                    New design
                  </button>
                </div>
              </div>
              <div className="ff-part-input-row">
                <input
                  value={followUp}
                  onChange={(event) => setFollowUp(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void applyFollowUp();
                    }
                  }}
                  placeholder='Change this design, like "make it twice as long" or "make it foldable"'
                />
                <button className="ff-apply-btn" type="button" onClick={() => void applyFollowUp()} disabled={busy || !followUp.trim()}>
                  Revise
                </button>
              </div>
              {history.length > 0 && (
                <ol className="ff-history">
                  {history.map((item, index) => (
                    <li key={index}>{item.text}</li>
                  ))}
                </ol>
              )}
            </div>
            {selectedPart && (
              <div className="ff-part-bar">
                <strong>Selected part: {selectedName}</strong>
                <div className="ff-part-input-row">
                  <input
                    value={partEdit}
                    onChange={(event) => setPartEdit(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void applyPartEdit();
                      }
                    }}
                    placeholder='Tell us what to change, like "make this thicker" or "add a mountain engraving"'
                  />
                  <button className="ff-apply-btn" type="button" onClick={() => void applyPartEdit()} disabled={busy}>
                    Apply
                  </button>
                </div>
              </div>
            )}
            <div className="ff-desc-card">
              <strong>About this design</strong>
              <p className="ff-muted" style={{ margin: "8px 0 0" }}>{textOf(recipe.summary)}</p>
              <ul className="ff-desc-list">
                {aboutBullets.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <aside className="ff-panel">
            <div>
              <h1>{textOf(recipe.title, "Custom outdoor piece")}</h1>
              <div className="ff-meta">
                {(MATERIAL_MAP[recipe.material]?.name ?? "Custom material")} · {formatDims(design.dimensionsMm)} · {formatWeight(design.weightGrams)}
              </div>
            </div>

            <div>
              <div className="ff-label">Color · {textOf(recipe.color.name, "Custom")}</div>
              <div className="ff-color-row">
                {colors.map((color) => (
                  <button
                    key={color.hex}
                    type="button"
                    className={"ff-swatch" + ((recipe.color?.hex || "").toLowerCase() === color.hex.toLowerCase() ? " active" : "")}
                    style={{ background: color.hex }}
                    aria-label={color.name}
                    onClick={() => void rebuild({ color })}
                  />
                ))}
              </div>
            </div>

            <div>
              <div className="ff-label">Material</div>
              <div className="ff-mat-row">
                {materials.map((material) => (
                  <button
                    key={material.id}
                    type="button"
                    className={"ff-chip" + (recipe.material === material.id ? " active" : "")}
                    onClick={() => void rebuild({ material: material.id, color: material.colors[0] })}
                  >
                    <span className="ff-mat-dot" style={{ background: material.colors[0]?.hex ?? "#888888" }} />
                    {material.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="ff-label">Quantity</div>
              <div className="ff-qty-row">
                {([1, 5, 25] as const).map((qty) => (
                  <button
                    key={qty}
                    type="button"
                    className={quantity === qty ? "active" : ""}
                    onClick={() => void rebuild({ quantity: qty })}
                  >
                    {qty === 1 ? "1 piece" : qty + " (" + (qty === 5 ? "18" : "34") + "% off)"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="ff-price">
                ${design.quote.total}
                <small>
                  ${design.quote.unitPrice * design.quote.quantity} for the piece{design.quote.quantity === 1 ? "" : "s"} + ${design.quote.shipping} shipping
                </small>
              </div>
              <div className="ff-muted">Made to order · Ships in {textOf(design.quote.leadTime)}</div>
            </div>

            <button className="ff-order-btn" type="button" onClick={() => void placeOrder()}>
              Order now · ${design.quote.total}
            </button>

            <div className="ff-secondary-row">
              <button className="ff-link" type="button" onClick={() => setShowFiles((value) => !value)}>
                {showFiles ? "Hide design files" : "Download " + design.fileKind + " file"}
              </button>
            </div>

            {showFiles && (
              <div className="ff-file-card">
                Prefer to make it yourself? Download the exact {design.fileKind} geometry.
                <div className="ff-file-actions">
                  <button type="button" onClick={downloadFile}>Download {design.fileKind}</button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([design.fileText], { type: "text/plain" });
                      window.open(URL.createObjectURL(blob), "_blank", "noopener");
                    }}
                  >
                    Open in new tab
                  </button>
                  <button type="button" onClick={() => void navigator.clipboard.writeText(design.fileText)}>
                    Copy file
                  </button>
                </div>
              </div>
            )}
          </aside>
        </main>
      )}

      {orderMessage && (
        <div className="ff-modal-backdrop" onClick={() => setOrderMessage("")}>
          <div className="ff-modal" onClick={(event) => event.stopPropagation()}>
            <h2>Order confirmed</h2>
            <p>{textOf(orderMessage)}</p>
            <button className="ff-order-btn" type="button" onClick={() => setOrderMessage("")}>
              Keep designing
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
