import {method,send} from '../lib/server/http.js';
import {toolDefinitions} from '../lib/server/tools.js';
import {OPENALEX_WORK_TYPES} from '../lib/shared/openalex-work-types.js';
import {MCP_VERSION,LEGACY_MCP_VERSION} from '../lib/server/mcp.js';

const toolNames=toolDefinitions.map(tool=>tool.name);
const jsonRequest=schema=>({required:true,content:{'application/json':{schema}}});
const invokeSchema={type:'object',properties:{name:{type:'string',enum:toolNames},arguments:{type:'object'}},required:['name'],additionalProperties:false};
const jsonRpcId={oneOf:[{type:'string'},{type:'integer'}]};
const mcpMetaSchema={
  type:'object',
  description:`Required on ${MCP_VERSION} requests, including notifications. Legacy ${LEGACY_MCP_VERSION} requests use handshake-era negotiation instead.`,
  properties:{
    'io.modelcontextprotocol/protocolVersion':{type:'string',const:MCP_VERSION},
    'io.modelcontextprotocol/clientCapabilities':{type:'object'},
    'io.modelcontextprotocol/clientInfo':{type:'object'},
    traceparent:{type:'string',description:'Optional W3C trace context propagated into KATA tool execution context.'},
    tracestate:{type:'string'},
    baggage:{type:'string'}
  },
  additionalProperties:true
};
const mcpRequestSchema={
  type:'object',
  description:`JSON-RPC 2.0 MCP request. ${MCP_VERSION} request/response calls are stateless and self-describing; notifications may omit routing headers but still carry the modern _meta envelope.`,
  properties:{
    jsonrpc:{type:'string',const:'2.0'},
    id:jsonRpcId,
    method:{type:'string',minLength:1},
    params:{type:'object',properties:{name:{type:'string'},arguments:{type:'object'},_meta:mcpMetaSchema},additionalProperties:true}
  },
  required:['jsonrpc','method'],
  additionalProperties:true
};
const mcpResponseSchema={
  type:'object',
  properties:{
    jsonrpc:{type:'string',const:'2.0'},
    id:{oneOf:[jsonRpcId,{type:'null'}]},
    result:{type:'object'},
    error:{type:'object',properties:{code:{type:'integer'},message:{type:'string'},data:{},_meta:{type:'object'}},required:['code','message'],additionalProperties:true}
  },
  required:['jsonrpc','id'],
  additionalProperties:true
};
const mcpHeaders=[
  {in:'header',name:'MCP-Protocol-Version',required:false,description:`Protocol revision. Required for ${MCP_VERSION} request/response calls, optional for modern notifications, and used by ${LEGACY_MCP_VERSION} compatibility traffic.`,schema:{type:'string',enum:[MCP_VERSION,LEGACY_MCP_VERSION]}},
  {in:'header',name:'Mcp-Method',required:false,description:`Routing method. Required and body-matched for ${MCP_VERSION} request/response calls; not required for modern notification POSTs.`,schema:{type:'string'}},
  {in:'header',name:'Mcp-Name',required:false,description:`Tool routing name for ${MCP_VERSION} tools/call requests. When present it must match params.name.`,schema:{type:'string'}}
];
const mcpResponses={
  200:{description:'JSON-RPC response for request/response calls',content:{'application/json':{schema:mcpResponseSchema}}},
  202:{description:'Accepted MCP notification; no JSON-RPC response body'},
  400:{description:'Invalid JSON-RPC envelope, MCP metadata, routing header/body mismatch, or unsupported protocol request',content:{'application/json':{schema:mcpResponseSchema}}},
  401:{description:'Bearer authentication required or invalid when MCP_BEARER_TOKEN is configured'},
  403:{description:'Origin rejected by the configured MCP origin allowlist'},
  406:{description:'Accept must permit both application/json and text/event-stream for Streamable HTTP request/response calls'},
  413:{description:'Request body exceeds the configured transport size limit'},
  415:{description:'Request Content-Type is not application/json'},
  500:{description:'Sanitized internal MCP transport or handler failure',content:{'application/json':{schema:mcpResponseSchema}}}
};

const schema={
  openapi:'3.1.0',
  info:{title:'KATA API',version:'3.0.0',description:'Stateless deterministic research and automation API. Remote MCP is available separately at /api/mcp.'},
  paths:{
    '/api/health':{get:{operationId:'getKataHealth',summary:'Health check',responses:{200:{description:'Healthy'}}}},
    '/api/capabilities':{get:{operationId:'getKataCapabilities',summary:'Discover KATA protocol, tool, MCP and model-bridge capabilities',responses:{200:{description:'Capability contract'}}}},
    '/api/openapi':{get:{operationId:'getKataOpenApi',summary:'Get this OpenAPI 3.1 description',responses:{200:{description:'OpenAPI document'}}}},
    '/api/search':{get:{operationId:'searchKataResearch',summary:'Live scholarly search',parameters:[{in:'query',name:'query',required:true,schema:{type:'string',maxLength:240}},{in:'query',name:'limit',schema:{type:'integer',minimum:1,maximum:25}},{in:'query',name:'source',schema:{type:'string',enum:['openalex','crossref','both'],default:'openalex'}},{in:'query',name:'fromYear',description:'Inclusive publication-year lower bound; provide with toYear and source=openalex.',schema:{type:'integer',minimum:1,maximum:9999}},{in:'query',name:'toYear',description:'Inclusive publication-year upper bound; provide with fromYear and source=openalex.',schema:{type:'integer',minimum:1,maximum:9999}},{in:'query',name:'workType',description:'Repeat once for each selected OpenAlex work type; supported only with source=openalex.',style:'form',explode:true,schema:{type:'array',minItems:1,maxItems:OPENALEX_WORK_TYPES.length,uniqueItems:true,items:{type:'string',enum:OPENALEX_WORK_TYPES}}}],responses:{200:{description:'Normalized scholarly works with provider-specific source IDs, per-provider status and exact applied filters'},400:{description:'Invalid year range/work types or filtering requested for an unsupported provider'}}}},
    '/api/invoke':{post:{operationId:'invokeKataTool',summary:'Invoke any canonical KATA tool',requestBody:jsonRequest(invokeSchema),responses:{200:{description:'Tool result'}}}},
    '/api/triage':{post:{operationId:'planKataTriage',summary:'Compatibility endpoint for kata_plan_triage',responses:{200:{description:'Plan'}}}},
    '/api/compile':{post:{operationId:'compileKataWorkflow',summary:'Compile workspace demonstrations',requestBody:jsonRequest(toolDefinitions.find(t=>t.name==='kata_compile_workflow').inputSchema),responses:{200:{description:'Compiled program or a request for clearer version 2 examples'}}}},
    '/api/execute':{post:{operationId:'executeKataProgram',summary:'Execute a deterministic compiled program',requestBody:jsonRequest(toolDefinitions.find(t=>t.name==='kata_execute_program').inputSchema),responses:{200:{description:'Next workspace snapshot'}}}},
    '/api/agents':{get:{operationId:'getKataAgentSchemas',summary:'KATA, OpenAI, Anthropic and Gemini tool definitions',responses:{200:{description:'Agent schemas'}}}},
    '/api/mcp':{post:{operationId:'callKataMcp',summary:`MCP ${MCP_VERSION} / ${LEGACY_MCP_VERSION} Streamable HTTP endpoint`,description:'Content-Type is application/json. Request/response calls must advertise both application/json and text/event-stream in Accept; accepted notifications return HTTP 202 without a JSON-RPC body.',parameters:mcpHeaders,requestBody:jsonRequest(mcpRequestSchema),responses:mcpResponses}}
  }
};

export default async function handler(req,res){if(!method(req,res,['GET']))return;return send(res,200,schema,{'Cache-Control':'public, max-age=300, s-maxage=300'});}
