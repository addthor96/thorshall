"use strict";

const { sessionAccess } = require("../lib/stats-auth");
const { renderAdminPage } = require("../lib/admin-page");

const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  "CDN-Cache-Control": "no-store",
  "Netlify-CDN-Cache-Control": "no-store",
  "Vary": "Cookie",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};

exports.handler = async function (event) {
  if (String(event.httpMethod || "GET").toUpperCase() !== "GET") {
    return { statusCode: 405, headers: { ...headers, Allow: "GET" }, body: "Method not allowed." };
  }
  if (sessionAccess(event) !== "admin") {
    const returnTo = event.queryStringParameters?.view === "hunts" ? "/admin?view=hunts" : "/admin";
    return { statusCode: 303, headers: { ...headers, Location: "/.netlify/functions/stats-session?return=" + encodeURIComponent(returnTo) }, body: "" };
  }
  if (event.queryStringParameters?.view === 'channel-check') {
    const reply = (statusCode, body) => ({statusCode, headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
    try {
      const client_id = process.env.TWITCH_CLIENT_ID;
      const grant = await fetch('https://id.twitch.tv/oauth2/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(4500),body:new URLSearchParams({client_id,client_secret:process.env.TWITCH_CLIENT_SECRET,grant_type:'client_credentials'})});
      if(!grant.ok)return reply(503,{verified:false});
      const token=(await grant.json()).access_token;
      const result=await fetch('https://api.twitch.tv/helix/users?login=4ddthor',{redirect:'error',signal:AbortSignal.timeout(4500),headers:{'Client-Id':client_id,Authorization:'Bearer '+token}});
      const {data}=await result.json();
      if(result.ok && data?.length===1 && data[0].login==='4ddthor' && /^[1-9]\d{0,19}$/.test(data[0].id))return reply(200,{login:data[0].login,id:data[0].id});
    } catch {}
    return reply(503,{verified:false});
  }
  if (event.queryStringParameters?.view === "hunts") {
    return require("./bonus-hunts-admin").handler(event);
  }
  return { statusCode: 200, headers, body: renderAdminPage() };
};
