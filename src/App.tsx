import { useMemo, useState } from "react";
import Studio from "./Studio";
import { readDesignResult, type ApiDesign } from "./designGuard";
import { designFailureNotice, diagnosticNotice, readDesignPayload, withElapsed } from "./designResponse";
import { colorsForMaterial, MATERIAL_MAP, MATERIALS } from "./engine/materials";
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
  const deadline = Date.now() + 120000;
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
  const [design, setDesign] = useState<ApiDesign | null>(null);
  const [quantity, setQuantity] = useState<1 | 5 | 25>(1);
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [partEdit, setPartEdit] = useState("");
  const [showFiles, setShowFiles] = useState(false);
  const [orderMessage, setOrderMessage] = useState("");

  const recipe = design?.recipe ?? null;
  const selectedName = useMemo(() => {
    if (!design || !selectedPart) return "";
    return design.mesh.parts.find((part) => part.id === selectedPart)?.name ?? selectedPart;
  }, [design, selectedPart]);

  const applyDesign = (payload: unknown) => {
    const parsed = readDesignResult(payload);
    if (!parsed.ok) {
      setNotice(parsed.error);
      return;
    }
    setDesign(parsed.design);
    setSelectedPart(null);
    setPartEdit("");
    setShowFiles(false);
    setOrderMessage("");
    if (parsed.design.manufacturing.closestNote) setNotice(parsed.design.manufacturing.closestNote);
    else setNotice("");
  };

  const runDesign = async (text = prompt) => {
    const request = text.trim();
    if (!request || busy) return;
    setPrompt(request);
    setBusy(true);
    setNotice("");
    const startedAt = performance.now();
    try {
      const response = await fetch("/api/design", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
        body: JSON.stringify({ prompt: request, quantity }),
      });
      const started = (await readDesignPayload(response)) as { jobId?: string };
      const elapsedMs = performance.now() - startedAt;
      if (!response.ok || isFailurePayload(started)) {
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
        applyDesign(await waitForJob(started.jobId));
        return;
      }
      applyDesign(started);
    } catch (error) {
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

  const runDiagnostic = async (kind: "ping" | "geometry" | "claude" | "slow") => {
    if (busy) return;
    setBusy(true);
    setNotice("");
    const startedAt = performance.now();
    try {
      const response = await fetch("/api/design", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
        body: JSON.stringify({ diagnostic: kind }),
      });
      const payload = await readDesignPayload(response);
      setNotice(diagnosticNotice(payload, performance.now() - startedAt));
    } catch (error) {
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
        setNotice(errorText(payload, "The design server returned HTTP " + response.status + " without a design result."));
        return;
      }
      const parsed = readDesignResult(payload);
      if (!parsed.ok) {
        setNotice(parsed.error);
        return;
      }
      setDesign(parsed.design);
      setQuantity(qty);
    } catch {
      setNotice("Could not update that option.");
    } finally {
      setBusy(false);
    }
  };

  const applyPartEdit = async () => {
    if (!design || !selectedPart || !partEdit.trim() || busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/revise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipe: design.recipe,
          partId: selectedPart,
          partName: selectedName,
          instruction: partEdit.trim(),
          quantity,
        }),
      });
      const started = (await readPayload(response)) as { jobId?: string };
      if (!response.ok || isFailurePayload(started)) {
        setNotice(errorText(started, "The design server returned HTTP " + response.status + " without a design result."));
        return;
      }
      if (started.jobId) {
        applyDesign(await waitForJob(started.jobId));
        return;
      }
      applyDesign(started);
    } catch (error) {
      setNotice(textOf(error instanceof Error ? error.message : error, "Could not apply that change."));
    } finally {
      setBusy(false);
    }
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

  const materials = recipe
    ? MATERIALS.filter((material) => {
        if (material.id === recipe.material) return true;
        if (recipe.process === "sew") return material.process === "sew";
        if (recipe.process === "print") return material.process === "print";
        if (recipe.process === "sheet") return material.process === "sheet";
        if (recipe.process === "cnc") return material.id === "birch_plywood" || material.id === "alu_5052";
        if (recipe.process === "mold") return material.id === "hdpe" || material.id === "birch_plywood";
        return false;
      })
    : [];
  const colors = recipe ? colorsForMaterial(recipe.material) : [];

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
        {textOf(notice) && <div className="ff-notice">{textOf(notice)}</div>}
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
          </div>
        )}
      </section>

      {!design && (
        <div className="ff-empty">
          Type what you want made. Fieldform designs that piece, shows it as a studio shot, and lets you order it. Starting points above only fill the prompt; they are not a catalog.
        </div>
      )}

      {design && recipe && (
        <main className="ff-studio">
          <div className="ff-stage-col">
            <Studio mesh={design.mesh} recipe={recipe} selectedPart={selectedPart} onSelectPart={setSelectedPart} />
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
                <li>{textOf(recipe.howItWorks)}</li>
                <li>{textOf(recipe.durability)}</li>
                <li>
                  Weighs about {formatWeight(design.weightGrams)} ({formatDims(design.dimensionsMm)}).
                </li>
                {recipe.highlights.slice(0, 3).map((item, index) => (
                  <li key={index}>{textOf(item)}</li>
                ))}
                {design.manufacturing.checks
                  .filter((check) => check.status !== "pass")
                  .map((check) => (
                    <li key={check.id}>{textOf(check.label)}: {textOf(check.detail)}</li>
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
                  ${design.quote.unitPrice * design.quote.quantity} + ${design.quote.shipping} shipping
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
