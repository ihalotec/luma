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

/**
 * Stateful parser to split inline `<think>...</think>` segments out of streamed content deltas,
 * in case the upstream `luna` endpoint emits reasoning inside tags instead of `reasoning_content`.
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
        const openIdx = this.buffer.indexOf('<think>');
        if (openIdx !== -1) {
          answer += this.buffer.slice(0, openIdx);
          this.buffer = this.buffer.slice(openIdx + 7);
          this.insideThink = true;
        } else {
          // Hold back up to 6 trailing chars in case `<think>` is split across chunks
          const safeLen = Math.max(0, this.buffer.length - 6);
          answer += this.buffer.slice(0, safeLen);
          this.buffer = this.buffer.slice(safeLen);
          break;
        }
      } else {
        const closeIdx = this.buffer.indexOf('</think>');
        if (closeIdx !== -1) {
          thought += this.buffer.slice(0, closeIdx);
          this.buffer = this.buffer.slice(closeIdx + 8);
          this.insideThink = false;
        } else {
          const safeLen = Math.max(0, this.buffer.length - 7);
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
