import * as React from "react";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Minimal, safely-escaped renderer for the Markdown subset Telegram accepts
 * via Telethon's "md" parse mode (bold, italic, strike, inline code) plus
 * newlines. Links and bare URLs are auto-detected by Telegram on send.
 */
export function renderMarkdownLite(text: string): string {
  let html = escapeHtml(text);
  const codes: string[] = [];
  html = html.replace(/`([^`]+)`/g, (_m, code) => {
    const idx = codes.length;
    codes.push(`<code>${code}</code>`);
    return `\u0000C${idx}\u0000`;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<em>$1</em>");
  html = html.replace(/~~([^~]+)~~/g, "<s>$1</s>");
  html = html.replace(/\u0000C(\d+)\u0000/g, (_m, idx) => codes[Number(idx)] ?? "");
  html = html.replace(/\n/g, "<br/>");
  return html;
}

export function MarkdownLite({ text, className }: { text: string; className?: string }) {
  return <span className={className} dangerouslySetInnerHTML={{ __html: renderMarkdownLite(text) }} />;
}