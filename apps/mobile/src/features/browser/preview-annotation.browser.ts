import type {
  ElementContextDetails,
  PreviewAnnotationPoint,
  PreviewAnnotationRect,
} from "@t3tools/contracts";
import { getElementContext } from "react-grab/primitives";

import {
  addStrokePoint,
  openStrokePath,
  startStroke,
  strokeBounds,
} from "../../../../desktop/src/preview/AnnotationStroke";
import { pickElementAtPoint } from "../../../../desktop/src/preview/PickTarget";
import { withoutPreviewAssetToken } from "../../../../desktop/src/preview/PreviewAssetUrl";
import type { PreviewSelection } from "./previewAnnotation";

declare global {
  interface Window {
    T3Annotation: { changed(session: string, payload: string): void };
  }
}

const strokeWidth = 4;
const svgNamespace = "http://www.w3.org/2000/svg";

async function details(element: Element): Promise<ElementContextDetails> {
  const clean = (value: string, limit = 2048) =>
    withoutPreviewAssetToken(value, location.origin).slice(0, limit);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const context = await Promise.race([
    getElementContext(element),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 1200);
    }),
  ])
    .catch(() => null)
    .finally(() => clearTimeout(timer));
  const frame = context?.stack?.[0];
  return {
    pageUrl: clean(location.href),
    pageTitle: clean(document.title) || null,
    tagName: element.localName.slice(0, 255),
    selector: context?.selector ? clean(context.selector) : null,
    htmlPreview: context ? clean(context.htmlPreview, 8000) : clean(element.outerHTML, 500),
    componentName: context?.componentName ? clean(context.componentName) : null,
    source: frame
      ? {
          functionName: frame.functionName ? clean(frame.functionName) : null,
          fileName: frame.fileName ? clean(frame.fileName) : null,
          lineNumber: frame.lineNumber ?? null,
          columnNumber: frame.columnNumber ?? null,
        }
      : null,
    styles: clean(context?.styles ?? "", 8000),
  };
}

function normalizedViewportCrop(rect: PreviewAnnotationRect) {
  const viewport = window.visualViewport;
  const width = viewport?.width ?? innerWidth;
  const height = viewport?.height ?? innerHeight;
  const left = rect.x - (viewport?.offsetLeft ?? 0);
  const top = rect.y - (viewport?.offsetTop ?? 0);
  const x = Math.max(0, left - 8);
  const y = Math.max(0, top - 8);
  return {
    x: x / width,
    y: y / height,
    width: (Math.min(width, left + rect.width + 8) - x) / width,
    height: (Math.min(height, top + rect.height + 8) - y) / height,
  };
}

export function start(session: string) {
  const host = document.createElement("div");
  host.style.cssText =
    "all:initial;position:fixed;inset:0;z-index:2147483647;touch-action:none;user-select:none;pointer-events:auto";
  const root = host.attachShadow({ mode: "closed" });
  const canvas = document.createElementNS(svgNamespace, "svg");
  canvas.style.cssText =
    "width:100%;height:100%;pointer-events:none;stroke:#2563eb;stroke-linecap:round;stroke-linejoin:round;fill:none";
  root.append(canvas);
  const raiseOverlay = (event?: Event) => {
    if (event?.target === host) return;
    const parent =
      document.activeElement?.closest("dialog:modal") ??
      Array.from(document.querySelectorAll("dialog:modal")).at(-1) ??
      document.documentElement;
    if (host.parentElement !== parent) parent.append(host);
    if (host.showPopover) {
      if (host.matches(":popover-open")) host.hidePopover();
      host.popover = "manual";
      host.showPopover();
    }
  };
  raiseOverlay();
  document.addEventListener("toggle", raiseOverlay, true);
  const box = document.createElementNS(svgNamespace, "rect");
  box.style.cssText = "fill:#2563eb19;stroke-width:2";
  const outline = (rect: PreviewAnnotationRect) => {
    box.setAttribute("x", String(rect.x));
    box.setAttribute("y", String(rect.y));
    box.setAttribute("width", String(rect.width));
    box.setAttribute("height", String(rect.height));
    canvas.replaceChildren(box);
  };
  const publish = (selected: PreviewSelection | null) =>
    window.T3Annotation.changed(session, JSON.stringify(selected));

  let freehand = false;
  let ancestors: Element[] = [];
  let index = 0;
  let revision = 0;
  const clear = () => {
    revision++;
    ancestors = [];
    index = 0;
    canvas.replaceChildren();
    publish(null);
  };
  const select = async (next: number) => {
    const element = ancestors[next];
    if (!element?.isConnected) return clear();
    const current = ++revision;
    index = next;
    outline(element.getBoundingClientRect());
    publish(null);
    const context = await details(element);
    if (revision !== current) return;
    if (!element.isConnected) return clear();
    const rect = element.getBoundingClientRect();
    outline(rect);
    publish({
      kind: "element",
      element: context,
      crop: normalizedViewportCrop(rect),
      index,
      path: ancestors.map((node) => (node.localName + (node.id ? "#" + node.id : "")).slice(0, 80)),
    });
  };
  const pick = (point: PreviewAnnotationPoint) => {
    let node = pickElementAtPoint<Element>(
      document,
      point.x,
      point.y,
      (candidate) => candidate === host,
    );
    while (node && node !== document.documentElement && ancestors.length < 64) {
      const rect = node.getBoundingClientRect();
      if (
        point.x >= rect.left &&
        point.x < rect.right &&
        point.y >= rect.top &&
        point.y < rect.bottom
      )
        ancestors.push(node);
      const tree = node.getRootNode();
      node = node.parentElement ?? (tree instanceof ShadowRoot ? tree.host : null);
    }
    void select(0);
  };

  for (const type of ["touchstart", "touchmove", "touchend", "pointermove", "pointerup"]) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }
  host.oncontextmenu = host.onclick = (event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  host.onpointerdown = (event) => {
    if (!event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    host.setPointerCapture(event.pointerId);
    clear();
    const from = { x: event.clientX, y: event.clientY };
    const stroke = startStroke(from);
    let path = document.createElementNS(svgNamespace, "path");
    canvas.setAttribute("stroke-width", String(strokeWidth));
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      const point = { x: e.clientX, y: e.clientY };
      if (freehand) {
        const closed = addStrokePoint(stroke, point);
        if (closed) {
          path.setAttribute("d", closed);
          path = document.createElementNS(svgNamespace, "path");
        }
        if (!path.isConnected) canvas.append(path);
        path.setAttribute("d", openStrokePath(stroke));
        if (e.type === "pointerup")
          publish({
            kind: "stroke",
            crop: normalizedViewportCrop(strokeBounds(stroke, strokeWidth)),
          });
        return;
      }
      const rect = {
        x: Math.min(from.x, point.x),
        y: Math.min(from.y, point.y),
        width: Math.abs(from.x - point.x),
        height: Math.abs(from.y - point.y),
      };
      if (Math.max(rect.width, rect.height) < 8) {
        if (e.type === "pointerup") pick(point);
        return;
      }
      outline(rect);
      if (e.type === "pointerup") publish({ kind: "region", crop: normalizedViewportCrop(rect) });
    };
    host.onpointermove = move;
    host.onpointerup = move;
    host.onpointercancel = clear;
    host.onlostpointercapture = () => {
      host.onpointermove = host.onpointerup = null;
    };
  };
  const stop = () => {
    revision++;
    window.removeEventListener("resize", clear);
    window.removeEventListener("scroll", clear, true);
    document.removeEventListener("toggle", raiseOverlay, true);
    window.removeEventListener("pagehide", stop);
    host.remove();
  };
  window.addEventListener("resize", clear);
  window.addEventListener("scroll", clear, true);
  window.addEventListener("pagehide", stop);
  return (command: "parent" | "child" | "draw" | "pick" | "stop") => {
    if (command === "stop") return stop();
    if (command === "parent" || command === "child") {
      void select(index + (command === "parent" ? 1 : -1));
    } else {
      freehand = command === "draw";
      clear();
    }
  };
}
