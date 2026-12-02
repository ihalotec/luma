import PptxGenJS from 'pptxgenjs';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import type {
  DocumentArtifact,
  HtmlArtifact,
  SlideDeckArtifact,
  SlideThemeId,
  VisualArtifact,
} from '../types/chat';
import { getAspectDimensions, sanitizeSvgMarkup, svgToDataUrl } from './svgSanitizer';

export interface SlideThemePalette {
  id: SlideThemeId;
  name: string;
  bgHex: string;
  surfaceHex: string;
  inkHex: string;
  mutedHex: string;
  accentHex: string;
  borderHex: string;
}

export const SLIDE_THEMES: Record<SlideThemeId, SlideThemePalette> = {
  editorial: {
    id: 'editorial',
    name: 'Editorial Light',
    bgHex: 'FFFFFF',
    surfaceHex: 'F5F5F4',
    inkHex: '171717',
    mutedHex: '57534E',
    accentHex: '0F766E',
    borderHex: 'E7E5E4',
  },
  executive: {
    id: 'executive',
    name: 'Executive Dark',
    bgHex: '171717',
    surfaceHex: '262626',
    inkHex: 'F5F5F5',
    mutedHex: 'A3A3A3',
    accentHex: '2DD4BF',
    borderHex: '333333',
  },
  minimal: {
    id: 'minimal',
    name: 'Slate Minimal',
    bgHex: 'F8FAFC',
    surfaceHex: 'FFFFFF',
    inkHex: '0F172A',
    mutedHex: '475569',
    accentHex: '1D4ED8',
    borderHex: 'E2E8F0',
  },
  warm: {
    id: 'warm',
    name: 'Warm Paper',
    bgHex: 'FAF7F2',
    surfaceHex: 'F2ECE3',
    inkHex: '1C1917',
    mutedHex: '57534E',
    accentHex: 'B45309',
    borderHex: 'E5DDD2',
  },
};

function sanitizeFilename(raw: string, fallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportSlideDeckToPptx(deck: SlideDeckArtifact): Promise<void> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = deck.title;
  pptx.subject = deck.subtitle;
  pptx.author = 'Luma';

  const palette = SLIDE_THEMES[deck.theme] ?? SLIDE_THEMES.editorial;

  deck.slides.forEach((slide, index) => {
    const s = pptx.addSlide();
    s.background = { color: palette.bgHex };

    if (slide.speakerNotes) {
      s.addNotes(slide.speakerNotes);
    }

    // Subtle slide index footer
    if (slide.layout !== 'title') {
      s.addText(`${deck.title}  ·  ${index + 1} / ${deck.slides.length}`, {
        x: 0.7,
        y: 6.95,
        w: 11.9,
        h: 0.3,
        fontFace: 'DM Sans',
        fontSize: 9,
        color: palette.mutedHex,
      });
    }

    if (slide.layout === 'title') {
      s.addShape(pptx.ShapeType.rect, {
        x: 0.7,
        y: 2.0,
        w: 0.9,
        h: 0.08,
        fill: { color: palette.accentHex },
        line: { color: palette.accentHex, width: 0 },
      });
      s.addText(slide.title, {
        x: 0.7,
        y: 2.3,
        w: 11.8,
        h: 1.5,
        fontFace: 'Plus Jakarta Sans',
        fontSize: 40,
        bold: true,
        color: palette.inkHex,
      });
      if (slide.subtitle) {
        s.addText(slide.subtitle, {
          x: 0.7,
          y: 3.9,
          w: 10.5,
          h: 0.9,
          fontFace: 'DM Sans',
          fontSize: 18,
          color: palette.mutedHex,
        });
      }
      return;
    }

    // Standard header for content layouts
    s.addText(slide.title, {
      x: 0.7,
      y: 0.6,
      w: 11.9,
      h: 0.7,
      fontFace: 'Plus Jakarta Sans',
      fontSize: 28,
      bold: true,
      color: palette.inkHex,
    });

    if (slide.subtitle) {
      s.addText(slide.subtitle, {
        x: 0.7,
        y: 1.32,
        w: 11.5,
        h: 0.45,
        fontFace: 'DM Sans',
        fontSize: 14,
        color: palette.mutedHex,
      });
    }

    if (slide.layout === 'metrics' && slide.metrics && slide.metrics.length > 0) {
      const count = Math.min(slide.metrics.length, 3);
      const cardW = (11.9 - (count - 1) * 0.4) / count;
      slide.metrics.slice(0, 3).forEach((metric, mIdx) => {
        const xPos = 0.7 + mIdx * (cardW + 0.4);
        s.addShape(pptx.ShapeType.roundRect, {
          x: xPos,
          y: 2.25,
          w: cardW,
          h: 3.4,
          fill: { color: palette.surfaceHex },
          line: { color: palette.borderHex, width: 1 },
          rectRadius: 0.12,
        });
        s.addText(metric.value, {
          x: xPos + 0.3,
          y: 2.65,
          w: cardW - 0.6,
          h: 1.0,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 38,
          bold: true,
          color: palette.accentHex,
        });
        s.addText(metric.label, {
          x: xPos + 0.3,
          y: 3.8,
          w: cardW - 0.6,
          h: 0.5,
          fontFace: 'DM Sans',
          fontSize: 15,
          bold: true,
          color: palette.inkHex,
        });
        if (metric.note) {
          s.addText(metric.note, {
            x: xPos + 0.3,
            y: 4.35,
            w: cardW - 0.6,
            h: 0.9,
            fontFace: 'DM Sans',
            fontSize: 12,
            color: palette.mutedHex,
          });
        }
      });
      return;
    }

    if (slide.layout === 'two-column') {
      const leftItems = (slide.bullets ?? []).map((text) => ({
        text,
        options: { bullet: true, breakLine: true, paraSpaceAfter: 10 },
      }));
      const rightItems = (slide.rightBullets ?? []).map((text) => ({
        text,
        options: { bullet: true, breakLine: true, paraSpaceAfter: 10 },
      }));

      s.addShape(pptx.ShapeType.roundRect, {
        x: 0.7,
        y: 2.05,
        w: 5.7,
        h: 4.4,
        fill: { color: palette.surfaceHex },
        line: { color: palette.borderHex, width: 1 },
        rectRadius: 0.1,
      });
      s.addText(leftItems, {
        x: 1.0,
        y: 2.35,
        w: 5.1,
        h: 3.8,
        fontFace: 'DM Sans',
        fontSize: 15,
        color: palette.inkHex,
        valign: 'top',
      });

      s.addShape(pptx.ShapeType.roundRect, {
        x: 6.9,
        y: 2.05,
        w: 5.7,
        h: 4.4,
        fill: { color: palette.surfaceHex },
        line: { color: palette.borderHex, width: 1 },
        rectRadius: 0.1,
      });
      if (slide.rightTitle) {
        s.addText(slide.rightTitle, {
          x: 7.2,
          y: 2.3,
          w: 5.1,
          h: 0.45,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 16,
          bold: true,
          color: palette.accentHex,
        });
      }
      s.addText(rightItems, {
        x: 7.2,
        y: slide.rightTitle ? 2.85 : 2.35,
        w: 5.1,
        h: 3.3,
        fontFace: 'DM Sans',
        fontSize: 15,
        color: palette.inkHex,
        valign: 'top',
      });
      return;
    }

    if (slide.layout === 'quote' && slide.quote) {
      s.addText(`“${slide.quote}”`, {
        x: 1.2,
        y: 2.3,
        w: 10.8,
        h: 2.5,
        fontFace: 'Plus Jakarta Sans',
        fontSize: 26,
        italic: true,
        color: palette.inkHex,
      });
      if (slide.quoteAuthor) {
        s.addText(`— ${slide.quoteAuthor}`, {
          x: 1.2,
          y: 4.95,
          w: 10.8,
          h: 0.5,
          fontFace: 'DM Sans',
          fontSize: 15,
          bold: true,
          color: palette.accentHex,
        });
      }
      return;
    }

    // Default bullets / closing layout
    const bulletRuns = (slide.bullets ?? []).map((text) => ({
      text,
      options: { bullet: true, breakLine: true, paraSpaceAfter: 14 },
    }));
    if (bulletRuns.length > 0) {
      s.addText(bulletRuns, {
        x: 0.75,
        y: 2.15,
        w: 11.7,
        h: 4.3,
        fontFace: 'DM Sans',
        fontSize: 18,
        color: palette.inkHex,
        valign: 'top',
      });
    }
  });

  await pptx.writeFile({ fileName: `${sanitizeFilename(deck.title, 'presentation')}.pptx` });
}

export async function exportDocumentToDocx(doc: DocumentArtifact): Promise<void> {
  const children: Paragraph[] = [
    new Paragraph({
      text: doc.title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
    }),
  ];

  if (doc.subtitle) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: doc.subtitle, italics: true, color: '57534E' })],
        spacing: { after: 280 },
      })
    );
  }

  const lines = doc.content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('### ')) {
      children.push(
        new Paragraph({
          text: line.slice(4),
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 200, after: 80 },
        })
      );
    } else if (line.startsWith('## ')) {
      children.push(
        new Paragraph({
          text: line.slice(3),
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 260, after: 100 },
        })
      );
    } else if (line.startsWith('# ')) {
      children.push(
        new Paragraph({
          text: line.slice(2),
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 300, after: 120 },
        })
      );
    } else if (/^[-*]\s+/.test(line)) {
      children.push(
        new Paragraph({
          text: line.replace(/^[-*]\s+/, '').replace(/\*\*(.*?)\*\*/g, '$1'),
          bullet: { level: 0 },
          spacing: { after: 80 },
        })
      );
    } else {
      const cleanLine = line.replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1');
      children.push(
        new Paragraph({
          children: [new TextRun({ text: cleanLine })],
          spacing: { after: 140 },
        })
      );
    }
  }

  const docxFile = new Document({
    sections: [{ properties: {}, children }],
  });

  const blob = await Packer.toBlob(docxFile);
  triggerBlobDownload(blob, `${sanitizeFilename(doc.title, 'document')}.docx`);
}

export function exportDocumentToMarkdown(doc: DocumentArtifact): void {
  const md = `# ${doc.title}\n${doc.subtitle ? `\n_${doc.subtitle}_\n` : ''}\n${doc.content}\n`;
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeFilename(doc.title, 'document')}.md`);
}

export function exportVisualToSvg(visual: VisualArtifact): void {
  const safeSvg = sanitizeSvgMarkup(visual.svgMarkup, visual.aspectRatio);
  const blob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeFilename(visual.title, 'visual')}.svg`);
}

export async function exportVisualToPng(visual: VisualArtifact): Promise<void> {
  const safeSvg = sanitizeSvgMarkup(visual.svgMarkup, visual.aspectRatio);
  const { width, height } = getAspectDimensions(visual.aspectRatio);
  const scale = 2;
  const img = new Image();
  img.crossOrigin = 'anonymous';

  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not render visual for PNG export.'));
    img.src = svgToDataUrl(safeSvg);
  });

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to encode PNG.');
  triggerBlobDownload(blob, `${sanitizeFilename(visual.title, 'visual')}.png`);
}

export function exportHtmlArtifact(htmlArt: HtmlArtifact): void {
  const blob = new Blob([htmlArt.html], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeFilename(htmlArt.title, 'page')}.html`);
}
