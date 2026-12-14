import type { DynamicToolUIPart, ToolUIPart, UIMessage } from 'ai';
import { isToolName, parseToolOutput, type ToolName, type ToolOutputs } from 'wms-contracts';

export type AnyToolPart = ToolUIPart | DynamicToolUIPart;

// Same checks as the `ai` package's isToolOrDynamicToolUIPart/getToolOrDynamicToolName,
// kept local so this module stays type-only on `ai` (its runtime needs fetch).
export function isToolPart(part: UIMessage['parts'][number]): part is AnyToolPart {
  return part.type === 'dynamic-tool' || part.type.startsWith('tool-');
}

export function toolNameOf(part: AnyToolPart): string {
  return part.type === 'dynamic-tool' ? part.toolName : part.type.slice('tool-'.length);
}

/**
 * What the UI should show for one tool call. MCP tools reach the browser as
 * `dynamic-tool` parts whose output is the raw MCP CallToolResult
 * (`{ content, structuredContent, isError }`); statically typed `tool-<name>`
 * parts are handled the same way.
 */
export type ToolView =
  | { status: 'loading'; toolName: ToolName }
  | { status: 'error'; toolName: ToolName; message?: string }
  /** The output did not match the shared contract: never paint unvalidated data. */
  | { status: 'invalid'; toolName: ToolName }
  | { [K in ToolName]: { status: 'ready'; toolName: K; data: ToolOutputs[K] } }[ToolName];

interface McpCallToolResult {
  isError?: boolean;
  structuredContent?: unknown;
  content?: { type: string; text?: string }[];
}

function mcpErrorText(result: McpCallToolResult): string | undefined {
  const text = (result.content ?? [])
    .filter((c) => c.type === 'text' && c.text)
    .map((c) => c.text)
    .join('\n');
  return text || undefined;
}

/** Returns null for tools without a component (unknown names): render nothing. */
export function resolveToolPart(part: AnyToolPart): ToolView | null {
  const toolName = toolNameOf(part);
  if (!isToolName(toolName)) return null;

  switch (part.state) {
    case 'input-streaming':
    case 'input-available':
      return { status: 'loading', toolName };
    case 'output-error':
      return { status: 'error', toolName, message: part.errorText };
    case 'output-available': {
      const output = (part.output ?? {}) as McpCallToolResult;
      if (output.isError) return { status: 'error', toolName, message: mcpErrorText(output) };
      const parsed = parseToolOutput(toolName, output.structuredContent);
      if (!parsed.success) return { status: 'invalid', toolName };
      return { status: 'ready', toolName, data: parsed.data } as ToolView;
    }
    default:
      return null;
  }
}

export function messageText(message: UIMessage): string {
  return message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('');
}

/** Tool parts the UI knows how to render, in stream order. */
export function renderableToolParts(message: UIMessage): AnyToolPart[] {
  return message.parts.filter(
    (part): part is AnyToolPart => isToolPart(part) && isToolName(toolNameOf(part))
  );
}

/** Tool-only steps still show their component while the reply text streams in. */
export function hasVisibleContent(message: UIMessage): boolean {
  return messageText(message).length > 0 || renderableToolParts(message).length > 0;
}

/** Window used when a chart/table row asks for a SKU's stock trend. */
export const HISTORY_FOLLOW_UP_DAYS = 30;
