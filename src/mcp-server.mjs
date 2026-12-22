import {
  PACKAGE_NAME,
  PACKAGE_VERSION,
  SUPPORTED_MCP_PROTOCOLS,
} from './constants.mjs';
import { MCP_TOOLS, dispatchToolCall } from './tools.mjs';

const SERVER_INSTRUCTIONS =
  'Brandon acceptance critic for websites. Use brandon_gates for fast zero-API-key browser launch gates, brandon_audit for calibrated visual + brandon.md review (PASS/FIX with capped blockers), and brandon_init_rules to scaffold brandon.md. Fix only listed blockers and run at most 2 fix iterations.';

export function negotiateProtocolVersion(requestedVersion) {
  if (typeof requestedVersion === 'string' && SUPPORTED_MCP_PROTOCOLS.includes(requestedVersion)) {
    return requestedVersion;
  }
  return SUPPORTED_MCP_PROTOCOLS[0];
}

function makeSuccess(id, result) {
  return {
    jsonrpc: '2.0',
    id,
    result,
  };
}

function makeError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: err,
  };
}

/**
 * Pure JSON-RPC 2.0 request/notification handler for MCP stdio.
 * Returns a response object for requests, or null for notifications.
 */
export async function handleJsonRpcMessage(msg, ctx = {}) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return makeError(null, -32600, 'Invalid Request: expected JSON object');
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const id = hasId ? msg.id : null;

  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return hasId ? makeError(id, -32600, 'Invalid Request: jsonrpc must be "2.0" and method must be a string') : null;
  }

  const { method, params } = msg;

  // JSON-RPC notifications have no id and MUST NOT produce a response
  if (!hasId) {
    return null;
  }

  if (method === 'initialize') {
    const requestedVersion = params?.protocolVersion;
    const protocolVersion = negotiateProtocolVersion(requestedVersion);
    return makeSuccess(id, {
      protocolVersion,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: {
        name: PACKAGE_NAME,
        version: PACKAGE_VERSION,
      },
      instructions: SERVER_INSTRUCTIONS,
    });
  }

  if (method === 'ping') {
    return makeSuccess(id, {});
  }

  if (method === 'tools/list') {
    return makeSuccess(id, {
      tools: MCP_TOOLS,
    });
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const toolArgs = params?.arguments ?? {};
    if (typeof toolName !== 'string' || !toolName) {
      return makeError(id, -32602, 'Invalid params: tool "name" must be a non-empty string');
    }
    if (toolArgs !== null && (typeof toolArgs !== 'object' || Array.isArray(toolArgs))) {
      return makeError(id, -32602, 'Invalid params: "arguments" must be an object');
    }

    const exists = MCP_TOOLS.some((t) => t.name === toolName);
    if (!exists) {
      return makeError(id, -32602, `Unknown tool: ${toolName}`);
    }

    try {
      const mcpCtx = {
        ...ctx,
        mcpMode: true,
        workspaceRoot:
          ctx?.workspaceRoot || process.env.BRANDON_WORKSPACE_ROOT || process.cwd(),
      };
      const result = await dispatchToolCall(toolName, toolArgs || {}, mcpCtx);
      return makeSuccess(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
          },
        ],
        isError: false,
      });
    } catch (err) {
      const message = err?.message || String(err);
      return makeSuccess(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                error: message,
                code: err?.code || 'TOOL_EXECUTION_ERROR',
              },
              null,
              2
            ),
          },
        ],
        isError: true,
      });
    }
  }

  return makeError(id, -32601, `Method not found: ${method}`);
}

/**
 * Starts the newline-delimited JSON-RPC 2.0 MCP stdio server.
 * Strictly writes JSON-RPC frames to `output` (stdout) and diagnostics to `errStream` (stderr).
 */
export function startMcpStdioServer({
  input = process.stdin,
  output = process.stdout,
  errStream = process.stderr,
  ctx = {},
} = {}) {
  let buffer = '';
  let closed = false;
  let pending = 0;

  const writeFrame = (obj) => {
    if (closed || !obj) return;
    output.write(`${JSON.stringify(obj)}\n`);
  };

  const logErr = (line) => {
    try {
      errStream.write(`[brandon-mcp] ${line}\n`);
    } catch {
      // ignore stderr write failures
    }
  };

  const processLine = async (rawLine) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch (err) {
      writeFrame(makeError(null, -32700, `Parse error: ${err.message}`));
      return;
    }

    pending++;
    try {
      const response = await handleJsonRpcMessage(msg, ctx);
      if (response) writeFrame(response);
    } catch (err) {
      logErr(`Unhandled error handling ${msg?.method || 'unknown'}: ${err?.message || err}`);
      if (msg && Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined) {
        writeFrame(makeError(msg.id, -32603, err?.message || 'Internal error'));
      }
    } finally {
      pending--;
      if (closed && pending === 0) {
        finishResolve?.();
      }
    }
  };

  let finishResolve = null;
  const donePromise = new Promise((resolve) => {
    finishResolve = resolve;
  });

  input.setEncoding('utf8');

  input.on('data', (chunk) => {
    buffer += chunk;
    let newlineIndex;
    while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIndex).replace(/\r$/, '');
      buffer = buffer.slice(newlineIndex + 1);
      void processLine(line);
    }
  });

  input.on('end', () => {
    const trailing = buffer.trim();
    buffer = '';
    const finish = () => {
      closed = true;
      if (pending === 0) finishResolve?.();
    };
    if (trailing) {
      void processLine(trailing).finally(finish);
    } else {
      finish();
    }
  });

  input.on('error', (err) => {
    logErr(`stdin error: ${err.message}`);
    closed = true;
    if (pending === 0) finishResolve?.();
  });

  input.resume();
  return donePromise;
}
