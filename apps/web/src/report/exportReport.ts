/*
 * A report out of the app: printed, or saved as one HTML file that opens in
 * any browser. The file is a snapshot of the report as shown (charts as
 * drawn, every table view open), with the app's styles and a line saying
 * what made it and when. Controls that only work in the app are left out.
 */

/** Text safe inside HTML. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export interface ReportPage {
  /** The page's title (the report's heading). */
  title: string;
  /** The report's markup, as the app rendered it. */
  body: string;
  /** The app's styles. */
  css: string;
  exportedAt: Date;
  engine: string;
}

/** Shown on its own, the report sits in the page instead of over the globe. */
const PAGE_CSS = `
html, body { height: auto; margin: 0; background: var(--bg); color: var(--text); }
.report-view { position: static; overflow: visible; }
.export-note { max-width: 1100px; margin: 0 auto; padding: 16px 24px 0; color: var(--muted); font-size: 12px; }
`;

/** The whole page: a standalone HTML document. */
export function reportPage({ title, body, css, exportedAt, engine }: ReportPage): string {
  const when = exportedAt.toISOString().replace("T", " ").slice(0, 16);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="WhatIfSim, engine ${escapeHtml(engine)}">
<title>${escapeHtml(title)}</title>
<style>
${css.replace(/<\/style/gi, "<\\/style")}
${PAGE_CSS}
</style>
</head>
<body>
<p class="export-note">Saved from WhatIfSim (engine ${escapeHtml(engine)}) on ${escapeHtml(when)} UTC.</p>
<div class="report-view">${body}</div>
</body>
</html>
`;
}

/** "demo-operation-odds.html": the scenario's name and the report, as a file name. */
export function reportFileName(title: string, report: string): string {
  const slug = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/[^\w\s-]+/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .toLowerCase()
      .slice(0, 80);
  return `${[slug(title) || "scenario", slug(report)].filter(Boolean).join("-")}.html`;
}

/** The app's own styles, as text (Cesium's are left out: the report has no globe). */
export function collectCss(sheets: Iterable<CSSStyleSheet> = document.styleSheets): string {
  const keep = (rules: CSSRuleList): string[] => {
    const out: string[] = [];
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        if (!/cesium/i.test(rule.selectorText)) out.push(rule.cssText);
      } else if (rule instanceof CSSMediaRule) {
        const inner = keep(rule.cssRules);
        if (inner.length > 0) out.push(`@media ${rule.conditionText} {\n${inner.join("\n")}\n}`);
      } else {
        out.push(rule.cssText);
      }
    }
    return out;
  };
  const parts: string[] = [];
  for (const sheet of Array.from(sheets)) {
    try {
      parts.push(...keep(sheet.cssRules));
    } catch {
      // A sheet from another origin cannot be read; the report's styles are all the app's own.
    }
  }
  return parts.join("\n");
}

/** The report as shown, ready to leave the app: every table view open, and nothing that only works in the app. */
export function snapshotMarkup(doc: HTMLElement): string {
  const copy = doc.cloneNode(true) as HTMLElement;
  for (const d of Array.from(copy.querySelectorAll("details"))) d.open = true;
  for (const el of Array.from(copy.querySelectorAll(".screen-only, .chart-tooltip"))) el.remove();
  return copy.outerHTML;
}

/** The report shown in the main view, if any. */
export function shownReport(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".report-view .report-doc");
}

/** Save the report shown as an HTML file. Returns false when no report is shown. */
export function saveReportHtml(title: string, report: string, engine: string): boolean {
  const doc = shownReport();
  if (!doc) return false;
  const heading = doc.querySelector("h1")?.textContent?.trim() || title || "WhatIfSim report";
  const page = reportPage({ title: heading, body: snapshotMarkup(doc), css: collectCss(), exportedAt: new Date(), engine });
  const url = URL.createObjectURL(new Blob([page], { type: "text/html" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = reportFileName(title, report);
  document.body.append(a);
  a.click();
  a.remove();
  // Revoked later: some browsers start the download only after the click handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

/**
 * While the report is printed, its table views are open (a closed one would
 * print as a bare "Show as a table"); afterwards they are as they were.
 */
export function openTablesWhilePrinting(): () => void {
  let opened: HTMLDetailsElement[] = [];
  const before = () => {
    opened = Array.from(document.querySelectorAll<HTMLDetailsElement>(".report-doc details:not([open])"));
    for (const d of opened) d.open = true;
  };
  const after = () => {
    for (const d of opened) d.open = false;
    opened = [];
  };
  window.addEventListener("beforeprint", before);
  window.addEventListener("afterprint", after);
  return () => {
    window.removeEventListener("beforeprint", before);
    window.removeEventListener("afterprint", after);
  };
}
