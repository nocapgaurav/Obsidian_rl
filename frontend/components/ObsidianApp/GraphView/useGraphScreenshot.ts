"use client";

import { useCallback, type RefObject } from "react";

// SVG attributes we copy from computed style onto the clone — anything not
// in this list won't survive the host stylesheet getting stripped.
const STYLE_PROPS = [
  "fill",
  "stroke",
  "stroke-width",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "font-size",
  "font-family",
];

type Args = {
  svgRef: RefObject<SVGSVGElement | null>;
  wrapRef: RefObject<HTMLDivElement | null>;
  size: { w: number; h: number };
};

// Returns a callback that captures the graph's SVG as a PNG and writes it to
// the system clipboard. Falls back to a `graph.png` download when the async
// clipboard API isn't available (Safari quirks, older browsers, insecure
// contexts) or the write rejects (undecodable image, missing gesture).
export function useGraphScreenshot({ svgRef, wrapRef, size }: Args) {
  const copyScreenshot = useCallback(async () => {
    const src = svgRef.current;
    if (!src || typeof window === "undefined") return;
    // Inline computed styles so the serialized SVG (loaded into a detached
    // <img>) still has its colors — without the host page's stylesheet, our
    // Tailwind classes would resolve to nothing.
    const clone = src.cloneNode(true) as SVGSVGElement;
    const srcNodes = src.querySelectorAll<SVGElement>("*");
    const dstNodes = clone.querySelectorAll<SVGElement>("*");
    srcNodes.forEach((el, i) => {
      const dst = dstNodes[i];
      if (!dst) return;
      const computed = window.getComputedStyle(el);
      for (const prop of STYLE_PROPS) {
        const v = computed.getPropertyValue(prop);
        if (v) dst.setAttribute(prop, v);
      }
    });
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const xml = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = new Image();
      img.src = url;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("SVG image load failed"));
      });
      const canvas = document.createElement("canvas");
      const dpr = window.devicePixelRatio || 1;
      canvas.width = size.w * dpr;
      canvas.height = size.h * dpr;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      // Match the graph pane background so the screenshot doesn't have a
      // transparent / white halo around the nodes.
      const bg = window.getComputedStyle(
        wrapRef.current ?? document.body,
      ).backgroundColor;
      ctx.fillStyle = bg && bg !== "rgba(0, 0, 0, 0)" ? bg : "#1e1e1e";
      ctx.fillRect(0, 0, size.w, size.h);
      ctx.drawImage(img, 0, 0, size.w, size.h);
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png"),
      );
      if (!pngBlob) return;
      // Async clipboard image writes require ClipboardItem + clipboard.write
      // in a secure context, gated on a user gesture. Safari historically
      // ships partial support and rejects on undecodable PNGs. Detect both
      // APIs before attempting the write, and fall back to a download so the
      // screenshot is still recoverable.
      const canAsyncClipboard =
        typeof navigator !== "undefined" &&
        typeof navigator.clipboard?.write === "function" &&
        typeof ClipboardItem !== "undefined";
      if (canAsyncClipboard) {
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ "image/png": pngBlob }),
          ]);
          return;
        } catch (writeErr) {
          console.warn(
            "Clipboard write failed, falling back to download",
            writeErr,
          );
        }
      }
      const downloadUrl = URL.createObjectURL(pngBlob);
      try {
        const a = document.createElement("a");
        a.href = downloadUrl;
        a.download = "graph.png";
        document.body.appendChild(a);
        a.click();
        a.remove();
      } finally {
        URL.revokeObjectURL(downloadUrl);
      }
    } catch (err) {
      console.error("Copy screenshot failed", err);
    } finally {
      URL.revokeObjectURL(url);
    }
  }, [svgRef, wrapRef, size]);

  return { copyScreenshot };
}
