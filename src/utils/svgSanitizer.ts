/**
 * Strict SVG sanitizer for AI-generated vector visuals.
 * Blocks executable elements, event handler attributes, unsafe URI schemes,
 * and external references while preserving crisp vector illustration markup.
 */

const BLOCKED_TAGS = [
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'audio',
  'video',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'textarea',
  'button',
  'applet',
];

export function sanitizeSvgMarkup(rawSvg: string, aspectRatio: '1:1' | '16:9' | '4:3' = '16:9'): string {
  if (!rawSvg || typeof rawSvg !== 'string') {
    return createFallbackSvg('Visual Canvas', aspectRatio);
  }

  let cleaned = rawSvg.trim();

  // Extract the first <svg ...>...</svg> block if wrapped in markdown fences or extra prose
  const svgMatch = cleaned.match(/<svg[\s\S]*?<\/svg>/i);
  if (!svgMatch) {
    return createFallbackSvg('Visual Canvas', aspectRatio);
  }
  cleaned = svgMatch[0];

  // Remove XML processing instructions, DOCTYPE, and comments
  cleaned = cleaned.replace(/<\?[\s\S]*?\?>/g, '');
  cleaned = cleaned.replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');

  // Strip blocked tags and their inner contents
  for (const tag of BLOCKED_TAGS) {
    const pairedRegex = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    const selfClosingRegex = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(pairedRegex, '').replace(selfClosingRegex, '');
  }

  // Strip all inline event handlers (onload=, onclick=, onerror=, etc.)
  cleaned = cleaned.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Strip javascript:, vbscript:, data:text/html in href / xlink:href / src
  cleaned = cleaned.replace(
    /\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"]*"|'\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^']*')/gi,
    ''
  );

  // Strip external http(s) hrefs on <image> or <use> to prevent data exfiltration / SSRF
  cleaned = cleaned.replace(
    /\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"\s*https?:[^"]*"|'\s*https?:[^']*')/gi,
    ''
  );

  // Strip CSS url(http...) or expression() in style attributes
  cleaned = cleaned.replace(
    /style\s*=\s*"([^"]*)"/gi,
    (_m, styleVal: string) => {
      const safeStyle = styleVal
        .replace(/expression\s*\([^)]*\)/gi, '')
        .replace(/url\s*\(\s*['"]?\s*(?:https?:|javascript:)[^)]*\)/gi, '');
      return `style="${safeStyle}"`;
    }
  );

  // Ensure root <svg> has xmlns and viewBox
  const defaultDims = getAspectDimensions(aspectRatio);
  if (!/\bxmlns\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(
      /<svg\b/i,
      `<svg viewBox="0 0 ${defaultDims.width} ${defaultDims.height}"`
    );
  }

  return cleaned;
}

export function getAspectDimensions(aspectRatio: '1:1' | '16:9' | '4:3'): {
  width: number;
  height: number;
} {
  switch (aspectRatio) {
    case '1:1':
      return { width: 800, height: 800 };
    case '4:3':
      return { width: 960, height: 720 };
    case '16:9':
    default:
      return { width: 1200, height: 675 };
  }
}

export function createFallbackSvg(label: string, aspectRatio: '1:1' | '16:9' | '4:3' = '16:9'): string {
  const { width, height } = getAspectDimensions(aspectRatio);
  const safeLabel = label.replace(/[<>&"']/g, '').slice(0, 60) || 'Visual Canvas';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="lumaBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F5F5F4" />
      <stop offset="100%" stop-color="#E7E5E4" />
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#lumaBg)" />
  <circle cx="${Math.round(width * 0.5)}" cy="${Math.round(height * 0.44)}" r="${Math.round(Math.min(width, height) * 0.16)}" fill="#0F766E" opacity="0.14" />
  <rect x="${Math.round(width * 0.42)}" y="${Math.round(height * 0.36)}" width="${Math.round(width * 0.16)}" height="${Math.round(height * 0.16)}" rx="16" fill="#0F766E" opacity="0.85" />
  <text x="${Math.round(width * 0.5)}" y="${Math.round(height * 0.68)}" text-anchor="middle" font-family="DM Sans, sans-serif" font-size="24" font-weight="600" fill="#262626">${safeLabel}</text>
</svg>`;
}

export function svgToDataUrl(svgMarkup: string): string {
  const encoded = encodeURIComponent(svgMarkup)
    .replace(/'/g, '%27')
    .replace(/"/g, '%22');
  return `data:image/svg+xml;charset=utf-8,${encoded}`;
}
