/** Never log raw CLI stderr: it can contain signed platform URLs. */
export function cliFailureCode(error:unknown){
 const e=error as {stderr?:string;message?:string;code?:string;killed?:boolean};const text=String(e?.stderr||'')+' '+String(e?.message||'');
 if(/captcha|安全验证|安全限制|300012|risk control/i.test(text))return 'OPENCLI_PLATFORM_RESTRICTED';
 if(/AUTH_REQUIRED|login required|not logged in|请.*登录/i.test(text))return 'OPENCLI_LOGIN_REQUIRED';
 if(/extension.*(disconnect|not connected)|bridge.*(unavailable|not ready)|no.*browser.*connect|browser.*not connected|BROWSER_CONNECT/i.test(text))return 'OPENCLI_BROWSER_UNAVAILABLE';
 if(e?.killed||e?.code==='ETIMEDOUT'||/timed? out|timeout/i.test(text))return 'OPENCLI_TIMEOUT';
 if(error instanceof SyntaxError)return 'OPENCLI_FORMAT';
 return 'OPENCLI_READ_FAILED';
}
