const headers = {'content-type':'application/json','cache-control':'no-store'};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {status,headers});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function subject(token: string) {
  const part=token.split('.')[1];
  if (!part) return null;
  try { return JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/'))); }
  catch { return null; }
}

Deno.serve(async req => {
  const root=Deno.env.get('SUPABASE_URL');
  if (!root) return reply(503,{error:'UNAVAILABLE'});
  const endpoint=new URL(root);
  // Hard stop if copied outside the disposable CLI stack.
  if (endpoint.protocol!=='http:' || !['kong','127.0.0.1','localhost','supabase_kong_a6_readiness'].includes(endpoint.hostname)) {
    return reply(503,{error:'UNAVAILABLE'});
  }
  if (req.method!=='POST') return reply(405,{error:'METHOD_NOT_ALLOWED'});
  const bearer=req.headers.get('authorization')??'';
  if (!bearer.startsWith('Bearer ')) return reply(401,{error:'AUTH_REQUIRED'});
  try {
    const anon=Deno.env.get('SUPABASE_ANON_KEY');
    const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!anon || !service) return reply(503,{error:'UNAVAILABLE'});
    const verified=await fetch(new URL('/auth/v1/user',endpoint),{
      headers:{apikey:anon,authorization:bearer},redirect:'error',signal:AbortSignal.timeout(5000)
    });
    if (!verified.ok) return reply(401,{error:'AUTH_REQUIRED'});
    const user=await verified.json(), claims=subject(bearer.slice(7));
    if (!uuid.test(user?.id??'') || claims?.sub!==user.id || claims?.aal!=='aal2') {
      return reply(403,{error:'FORBIDDEN'});
    }
    const input=await req.json().catch(()=>null);
    if (!input || !uuid.test(input.taskId??'') || !['CONTEXT','STATUS','REASSIGN_VIA_REVIEW'].includes(input.action)) {
      return reply(400,{error:'INVALID_REQUEST'});
    }
    if (input.action==='STATUS' && (
      typeof input.expected!=='string'||!Number.isFinite(Date.parse(input.expected))||
      !['IN_PROGRESS','WAITING','DONE'].includes(input.status)||typeof (input.note??'')!=='string'||
      (input.note?.length??0)>800
    )) return reply(400,{error:'INVALID_REQUEST'});
    const transfer=input.action==='REASSIGN_VIA_REVIEW';
    if(transfer&&(typeof input.expected!=='string'||!Number.isFinite(Date.parse(input.expected))||
      !uuid.test(input.targetUserId??'')||typeof input.reason!=='string'||input.reason.trim().length<12||input.reason.length>200)){
      return reply(400,{error:'INVALID_TRANSFER'});
    }
    const rpc=transfer?'a7_transfer_via_review':'a6_task_command';
    const call=await fetch(new URL('/rest/v1/rpc/'+rpc,endpoint),{
      method:'POST',headers:{...headers,apikey:service,authorization:'Bearer '+service},
      body:JSON.stringify(transfer?{p_actor:user.id,p_aal:claims.aal,p_task:input.taskId,p_expected:input.expected,p_target:input.targetUserId,p_reason:input.reason}:{
        p_actor:user.id,p_aal:claims.aal,p_task:input.taskId,p_action:input.action,
        p_expected:input.action==='STATUS'?input.expected:null,
        p_status:input.action==='STATUS'?input.status:null,
        p_note:input.action==='STATUS'?input.note??null:null
      }),redirect:'error',signal:AbortSignal.timeout(10000)
    });
    if (!call.ok) return reply(503,{error:'UNAVAILABLE'});
    const result=await call.json();
    if (result?.ok===true) return reply(200,result);
    switch (result?.error) {
      case 'FORBIDDEN': return reply(403,{error:'FORBIDDEN'});
      case 'STALE_TASK': return reply(409,{error:'STALE_TASK'});
      case 'INVALID_TRANSFER': return reply(400,{error:'INVALID_TRANSFER'});
      case 'TARGET_OUT_OF_SCOPE': return reply(403,{error:'FORBIDDEN'});
      case 'INVALID_TRANSITION': return reply(409,{error:'INVALID_TRANSITION'});
      case 'DECISION_NOTE_REQUIRED': return reply(422,{error:'DECISION_NOTE_REQUIRED'});
      case 'INVALID_NOTE': return reply(400,{error:'INVALID_NOTE'});
      default: return reply(503,{error:'UNAVAILABLE'});
    }
  } catch { return reply(503,{error:'UNAVAILABLE'}); }
});
