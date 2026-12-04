export function isStreamCompleteSuccess(finishReason: unknown, sawDoneMarker = false): boolean {
  return finishReason === 'stop' || (finishReason === undefined && sawDoneMarker);
}

export function chatTerminalFrame(finishReason: unknown, sawDoneMarker = false) {
  return isStreamCompleteSuccess(finishReason, sawDoneMarker)
    ? { done: true }
    : { error: 'Response was interrupted before completion. Please try again.' };
}

export function formatSseFrame(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

function trailingTagPrefixLength(text: string, tag: string): number {
  const lastLt = text.lastIndexOf('<');
  if (lastLt === -1) return 0;
  const tail = text.slice(lastLt);
  if (tail.length >= tag.length) return 0;
  return tag.startsWith(tail.toLowerCase()) ? tail.length : 0;
}

/**
 * Stateful parser to split inline `<think>...</think>` segments out of streamed content deltas,
 * in case an upstream endpoint emits reasoning inside tags instead of `reasoning_content`.
 */
export class ThinkTagSplitter {
  private insideThink = false;
  private buffer = '';

  push(chunk: string): { thought: string; answer: string } {
    this.buffer += chunk;
    let thought = '';
    let answer = '';

    while (this.buffer.length > 0) {
      if (!this.insideThink) {
        const openIdx = this.buffer.search(/<think>/i);
        if (openIdx !== -1) {
          answer += this.buffer.slice(0, openIdx);
          this.buffer = this.buffer.slice(openIdx + 7);
          this.insideThink = true;
        } else {
          const hold = trailingTagPrefixLength(this.buffer, '<think>');
          const safeLen = this.buffer.length - hold;
          answer += this.buffer.slice(0, safeLen);
          this.buffer = this.buffer.slice(safeLen);
          break;
        }
      } else {
        const closeIdx = this.buffer.search(/<\/think>/i);
        if (closeIdx !== -1) {
          thought += this.buffer.slice(0, closeIdx);
          this.buffer = this.buffer.slice(closeIdx + 8);
          this.insideThink = false;
        } else {
          const hold = trailingTagPrefixLength(this.buffer, '</think>');
          const safeLen = this.buffer.length - hold;
          thought += this.buffer.slice(0, safeLen);
          this.buffer = this.buffer.slice(safeLen);
          break;
        }
      }
    }

    return { thought, answer };
  }

  flush(): { thought: string; answer: string } {
    const remainder = this.buffer;
    this.buffer = '';
    return this.insideThink ? { thought: remainder, answer: '' } : { thought: '', answer: remainder };
  }
}
