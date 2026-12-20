'use strict';
module.exports=String.raw`:root{color-scheme:dark;--bg:#0d1014;--panel:#171b21;--line:#2b3038;--muted:#a1abb8;--dim:#8c96a4;--gold:#efbf73;--mint:#7bd7b6;--red:#ffa596}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 34% -50%,#222931 0%,transparent 60%),var(--bg);color:#f3f4f6;font:15px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;font-variant-numeric:tabular-nums;min-height:100vh}
a{color:inherit;text-decoration:none}
svg{display:block}
.icon{width:18px;height:18px;flex:none}
h1,h2,p,dl,dd{margin:0}
h1{font-size:36px;line-height:1.16;letter-spacing:-1.15px;font-weight:640;overflow-wrap:anywhere}
h2{display:flex;align-items:center;gap:9px;font-size:16px;line-height:1.4;font-weight:580;letter-spacing:-.14px}
h2 .icon{color:var(--gold)}
.wrap{width:min(1134px,91.5vw);margin:0 auto}
header{background:#101318;border-bottom:1px solid #252a30}
.bar,.access,.logo,.lock,.identity,.heading,.stamp,.row,.tabs,.months summary,.history summary,.paymentlog>div,footer{display:flex;align-items:center}
.bar{min-height:88px}
.logo{
      display:flex;
      align-items:center;
      gap:14px;
      font-family:Georgia,"Times New Roman",serif;
      font-size:30px;
      font-weight:900;
      letter-spacing:.035em;
      color:#d79a43;
      text-shadow:0 2px 0 #3a1e0b,0 0 20px rgba(255,139,33,.16);
      white-space:nowrap;
    }
    .logo-mark{
      width:58px;height:58px;border-radius:50%;
      display:grid;place-items:center;
      border:1px solid rgba(238,164,73,.55);
      background:
        radial-gradient(circle at 50% 35%,#2a180e 0 28%,#100c09 60%,#080707 100%);
      box-shadow:inset 0 0 0 3px rgba(255,135,27,.08),0 0 18px rgba(255,105,0,.12);
    }
    .logo-mark svg{width:37px;height:37px}
.descriptor{color:var(--muted);font-size:14px;border-left:1px solid #363a41;padding-left:21px;margin-left:21px}
.access{margin-left:auto;gap:22px;color:var(--muted);font-size:13px}
.lock{gap:6px}
.lock .icon{width:16px}
.sample,.chip{white-space:nowrap;font-size:12px;font-weight:550;color:var(--gold);border-radius:30px;letter-spacing:.05px;background:#efbf7312;border:1px solid #efbf7338;padding:4px 11px;line-height:1.35}
.period{display:none;scroll-margin-top:85px}
.period:last-of-type,.period:target,.period.active{display:block}
.period:target~.period:last-of-type,.period.active~.period:last-of-type{display:none}
.heading,.row,footer,.paymentlog>div{justify-content:space-between;gap:16px}
.heading{padding:33px 0 25px;flex-wrap:wrap}
.identity{gap:15px;flex-wrap:wrap}
.identity span{color:var(--muted);font-size:12px;letter-spacing:.2px;background:#1b2027;border:1px solid #30363e;border-radius:5px;padding:3px 8px}
.stamp{margin-top:9px;color:var(--muted);font-size:13px;gap:7px;flex-wrap:wrap}
.stamp .icon{width:15px;height:15px}
.stamp i{font-style:normal;color:#727b88}
.tabs,.months summary{border:1px solid var(--line);border-radius:10px;background:#13171c;gap:3px;padding:4px}
.tabs a,.months a,.months summary{padding:8px 15px;display:block;font-size:13px;line-height:1.35;font-weight:550;color:var(--muted);border-radius:7px;text-align:center}
.tabs a:hover,.months a:hover,.history summary:hover{background:#ffffff07;color:white}
a[aria-current]{background:#373028!important;color:#f6ce8f!important;box-shadow:inset 0 0 0 1px #574533}
.months{position:relative;z-index:3}
.months summary{display:flex;gap:14px;padding:11px 16px}
.months nav{position:absolute;right:0;top:calc(100% + 7px);background:var(--panel);border:1px solid #393e48;border-radius:10px;box-shadow:0 12px 24px #0006;padding:5px;width:220px;max-height:270px;overflow:auto}
summary{list-style:none;cursor:pointer}summary::-webkit-details-marker{display:none}
a:focus-visible,summary:focus-visible,.tablewrap:focus-visible{outline:2px solid var(--gold);outline-offset:-2px}
.hero{display:grid;grid-template-columns:minmax(0,0.85fr) minmax(0,1.3fr);gap:18px}
.panel,.metrics{background:var(--panel);border:1px solid var(--line);border-radius:16px}
.earnings{position:relative;isolation:isolate;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;background:linear-gradient(125deg,#28241f 0%,#1c1d20 60%,#1f1e1b 100%);border-color:#473c2e}
.ridge{position:absolute;width:53%;right:-6px;bottom:83px;z-index:-1;color:var(--gold);opacity:.38;mask-image:linear-gradient(to left,black,rgba(0,0,0,.48) 55%,transparent 97%)}
.interior{padding:25px 27px 28px}
.earnings h2{color:#f3dfbf}
.chip{font-size:11.5px;display:inline-flex;align-items:center;gap:6px}
.chip:before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.paid,.confirmed,.partial,.closed{color:var(--mint);border-color:#7bd7b640;background:#7bd7b60e}
.review{color:var(--red);border-color:#ffa59647;background:#ffa5960e}
.big,.total,dd{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.big{font-size:clamp(36px,4.9vw,63px);letter-spacing:-2.6px;font-weight:580;line-height:1.13;color:#ffcf85;margin:24px 0 10px}
.big.waiting{font-size:clamp(26px,2.8vw,36px);letter-spacing:-1.15px;line-height:1.1;text-wrap:balance;margin:34px 0 14px}
.awaiting{display:flex;gap:8px;align-items:center;padding:22px 0 25px;margin:0 27px;border-top:1px solid #ffffff21;color:#bbb9b4;font-size:13px}
.awaiting span{margin-left:auto;font-weight:530;color:#efe3d2}
.awaiting .icon{width:16px;height:16px;color:#ceab78}
.products{display:flex;align-items:start;gap:clamp(25px,4.2vw,60px);margin:15px 0 4px}
.products dt{display:flex;align-items:center;gap:7px}
.products dt:before{content:"";width:8px;height:8px;border-radius:50%;background:var(--mint)}
.products dt.sbNgr:before{background:var(--gold)}
.products dd{font-size:clamp(20px,2vw,27px);letter-spacing:-.6px;line-height:1.25;font-weight:570;margin-top:3px}
.graph .ngr{color:var(--mint)}
.graph .sbNgr{color:var(--gold)}
.graph .sbNgr .line{stroke-dasharray:7 4}
@media(min-width:801px){.volume .metrics{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:1030px){.awaiting{margin:0 20px}}
@media(max-width:590px){
  .awaiting{margin:0 17px;font-size:12px;padding:15px 0}
  .products{gap:16px;justify-content:space-between}
  .products dt{font-size:12px;gap:5px}
  .big.waiting{margin-top:26px;font-size:clamp(23px,7.1vw,32px)}
}
@media(max-width:365px){.awaiting .icon{display:none}.products dt{font-size:11px}.products dd{font-size:18px}}

.explain{font-size:13px;color:#bfbab1;max-width:88%}
.settlement{display:grid;grid-template-columns:1fr 1fr;padding:19px 0 20px;margin:0 27px;border-top:1px solid #ffffff21;gap:16px}
.settlement div+div{padding-left:25px;border-left:1px solid #ffffff21}
dt{color:var(--muted);font-size:13px}
.settlement dt{color:#bbb9b4}
.settlement dd{font-size:22px;font-weight:530;margin-top:3px;letter-spacing:-.3px}
.trend{padding:25px 26px 19px;display:flex;flex-direction:column}
.trend .row{min-height:25px}
.trend h2 .icon{color:var(--mint)}
.unit,h2 small{font-size:11px;font-weight:600;color:var(--dim);letter-spacing:.8px}
.total{font-size:33px;font-weight:570;line-height:1.18;letter-spacing:-.95px;margin-top:8px}
.graph{width:100%;display:block;color:var(--mint);overflow:visible;margin:auto 0 0;padding-top:10px}
.graph text{fill:#9ca7b4;font:12px "Segoe UI",Arial,sans-serif}
.guide{stroke:#353b45;stroke-width:1;stroke-dasharray:3 4}
.baseline{stroke-dasharray:none;stroke:#454b51}
.line{fill:none;stroke:currentColor;stroke-width:2.8;stroke-linecap:round;stroke-linejoin:round}
.point{fill:currentColor;stroke:var(--panel);opacity:.001}
.point:hover,.end{opacity:1;fill:currentColor;stroke:#1d2928;stroke-width:1.5}
.glow{fill:currentColor;opacity:.24}
.negative{color:var(--red)}

.nochart{position:relative;display:grid;place-items:center;isolation:isolate;flex:1;min-height:114px;color:#adb5c0;font-size:13px;margin:12px 0 0}
.nochart:before{content:"";position:absolute;inset:0;z-index:-1;background-image:linear-gradient(to right,#3f484f63 1px,transparent 1px),linear-gradient(to bottom,#3f484f63 1px,transparent 1px);background-size:10% 25%;mask-image:linear-gradient(90deg,transparent 0%,#000 13%,#000 87%,transparent 100%)}
.nochart span{display:flex;align-items:center;gap:9px;border:1px solid #333a43;background:#1b2027;padding:9px 15px;border-radius:9px;text-align:center}
.nochart .icon{width:16px;height:16px;color:var(--mint)}
.nohistory,.period-label{display:flex;align-items:center;gap:10px}
.nohistory{padding:16px 21px;font-size:14px;font-weight:560}
.nohistory .icon,.nohistory span{color:var(--muted)}
.nohistory span{margin-left:auto;font-size:12px;font-weight:400}
.period-label{padding:9px 14px;background:#1d1e20;border:1px solid #383633;color:#f2c987;font-size:13px;font-weight:550;border-radius:9px}
.period-label .icon{width:16px;height:16px}
.chip.inactive{color:#e7c89c;background:rgba(204,152,82,.09)}
.earnings{min-height:260px}
.access{flex-wrap:wrap}
.stripe h2{flex-wrap:wrap}

.stripe{margin-top:25px}
.stripe h2{margin:0 0 11px 2px}
.stripe h2 small{padding-left:2px}
.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:22px 0}
.metrics div{padding:0 22px;min-width:0}
.metrics div+div{border-left:1px solid var(--line)}
.metrics dt{display:flex;align-items:center;gap:8px;line-height:1.25}
.metrics .icon{color:#ceab78;width:17px;height:17px}
.metrics dd{margin-top:10px;font-size:clamp(19px,2.15vw,26px);font-weight:560;line-height:1.2;letter-spacing:-.66px}
.paymentlog{color:var(--muted);font-size:14px;padding:16px 4px 0}
.paymentlog strong{color:var(--mint)}
.history{margin-top:24px;border-radius:12px;overflow:hidden;background:#14181e}
.history summary{gap:10px;padding:16px 21px;font-size:14px;font-weight:560}
.history summary .icon{color:var(--muted)}
.history summary span{margin-left:auto;font-size:12px;font-weight:400;color:var(--muted)}
details[open] summary .icon:last-child{transform:rotate(180deg)}
.tablewrap{overflow:auto;max-height:345px}
table{border-collapse:separate;border-spacing:0;width:100%;font-size:13px;text-align:right;white-space:nowrap}
th,td{padding:12px 13px;border-top:1px solid var(--line)}
th{position:sticky;top:0;color:var(--muted);font-weight:520;font-size:12px;background:#1d2129}
th:first-child,td:first-child{text-align:left;padding-left:21px}
th:last-child,td:last-child{padding-right:21px}
td span{color:var(--dim);font-size:12px;margin-left:4px}
.history p,footer{color:var(--dim);font-size:12px}
.history p{padding:15px 21px;border-top:1px solid var(--line)}
footer{padding:17px 2px 27px;align-items:flex-start}
footer span+span{white-space:nowrap}
.alert{padding:13px 18px;background:#352a1e;border:1px solid #6e5432;border-radius:10px;color:#ffd590;margin:17px auto;max-width:95vw;font-size:14px}
#notice{width:min(1134px,91.5vw)}




@media(max-width:1030px){
  .bar{min-height:76px}.logo{font-size:24px}.logo-mark{width:48px;height:48px}
  .wrap{width:93%}
  .metrics div{padding:0 15px}
  .metrics dt{font-size:12px;gap:6px}
  .metrics{padding:18px 0}
  .interior,.trend{padding:20px}
  .hero{grid-template-columns:minmax(0,.95fr) minmax(0,1.25fr);gap:14px}
  .settlement{margin:0 20px}
  .row{gap:7px} h2{font-size:15px}
  .earnings h2 .icon{display:none}
  .explain{max-width:85%}
  .graph text{font-size:14px}
}
@media(max-width:800px){
  .earnings{min-height:0}.nochart{min-height:100px}
  .hero{grid-template-columns:1fr}
  .big{font-size:46px;margin:12px 0 5px;letter-spacing:-1.9px}
  .settlement{padding:14px 0}
  .settlement dd{font-size:19px}
  .ridge{width:195px;bottom:64px}
  .earnings h2 .icon{display:block}
  .trend{padding:18px 20px 14px}
  .trend .row{min-height:22px}
  .graph{max-height:185px}
  .metrics{grid-template-columns:repeat(6,minmax(0,1fr));padding:0 16px}
  .metrics div,.metrics div+div{border:none;padding:15px 2px;grid-column:span 2}
  .activity .metrics div{grid-column:span 3}.activity .metrics div:nth-child(n+3){border-top:1px solid var(--line)}
  .metrics dd{font-size:21px;margin-top:7px}
  .heading{padding:24px 0 18px;gap:15px}
  .descriptor{display:none}
  footer{flex-wrap:wrap;gap:5px}
  .explain{max-width:90%}
  .stripe{margin-top:21px}
  .history{margin-top:17px}
}
@media(max-width:590px){
  .nochart span{padding:8px;font-size:12px}
  .nohistory{padding:15px}
  .period-label{padding:7px 10px;font-size:12px}
  .wrap{width:calc(100% - 32px)}
  .bar{min-height:66px}.logo{font-size:19px;gap:9px}
  .logo-mark{width:40px;height:40px}.logo-mark svg{width:28px;height:28px}
  .access{gap:12px}.lock{font-size:0;gap:0}.sample{font-size:11px}
  h1{font-size:29px}.identity{gap:10px}.identity span{font-size:11px}
  .stamp{font-size:11px;gap:5px;margin-top:6px}.stamp .icon{width:13px}
  .tabs,.months{width:100%}
  .months summary{justify-content:space-between}
  .months nav{width:100%}
  .tabs a{font-size:12px;flex:1;padding:8px 4px}
  .interior{padding:18px 17px 21px}
  .hero{gap:13px}.panel,.metrics{border-radius:13px}
  .settlement{margin:0 17px}
  .settlement div+div{padding-left:18px}
  .explain{font-size:12px;max-width:100%}
  .big{font-size:43px;margin-top:16px}
  .chip{font-size:11px;padding:4px 8px}
  .total{font-size:27px;margin-top:3px}
  .trend{padding:16px}
  .graph{padding-top:12px}
  .graph text{font-size:18px}
  .metrics{grid-template-columns:1fr 1fr;padding:0}
  .metrics div,.metrics div+div,.metrics div:nth-child(n+4){padding:15px;grid-column:auto}
  .metrics div:nth-child(n+3){border-top:1px solid var(--line)}
  .metrics div:nth-child(even){border-left:1px solid var(--line)}
  .activity .metrics div{grid-column:auto}
  .volume .metrics div:last-child{grid-column:span 2;display:flex;align-items:center;justify-content:space-between}
  .volume .metrics div:last-child dd{margin:0}
  .metrics dt{font-size:12px}.metrics dd{font-size:20px}.metrics .icon{width:15px}
  .history summary{padding:15px;gap:8px}
  .history p,footer{font-size:11px}
}
@media(max-width:365px){
  .metrics .icon,.earnings h2 .icon{display:none}
  .explain,.stamp{max-width:100%}
  .metrics div,.metrics div+div,.metrics div:nth-child(n+4){padding:13px 10px}
  .metrics dd{font-size:18px}
  .interior,.trend{padding:15px 13px}
  .settlement{margin:0 13px}
  .hero h2{font-size:14px}.tabs a{font-size:11px}
}
@media(max-width:385px){
 .logo{font-size:17px;gap:6px}.login .logo{font-size:18px}
 .logo-mark{width:36px;height:36px}.nochart .icon{display:none}
 .bar:has(.exit) .lock{display:none}
 .exit button{font-size:12px}
 .bar .sample{padding:3px 5px;font-size:10px}
}
@media print{
  .bar{min-height:62px}.logo{font-size:22px}
  .nochart:before{display:none}.nochart span,.period-label{background:white;color:#404652;border-color:#ccc}
  :root{color-scheme:light;--muted:#404652;--dim:#494c50;--bg:white;--panel:white;--gold:#67430a;--mint:#147451;--line:#ddd;--red:#b43530}
  body,header,.earnings,.identity span,.history,th{background:white;color:black}
  .logo,.big,.earnings h2,.explain,.settlement dt,.sample,.chip{color:black}
  .ridge,.tabs,.months,.history:not([open]){display:none}
  .wrap{width:100%}.bar{height:52px}.hero{grid-template-columns:1fr 1.25fr}.metrics{display:flex;justify-content:space-between}
  .metrics div,.metrics div+div,.metrics div:nth-child(n+4){padding:10px;border:none}
  .metrics .icon{display:none}.metrics dd{font-size:17px}.metrics dt{font-size:11px}
  .graph text{fill:#393e43}.guide{stroke:#ccc}.hero,.stripe{break-inside:avoid}
  .tablewrap{max-height:none;overflow:visible}td,th{padding:6px 3px;font-size:10px}
}

form{margin:0}
button,input,select{background:#111419;color:#f6f5f2;font:inherit;padding:10px 13px;border:1px solid #414852;border-radius:8px;outline-offset:4px;max-width:100%}
button{color:var(--gold);cursor:pointer;font-weight:600}
button:hover{background:#272828}
button.primary{background:var(--gold);color:#18130d;border-color:var(--gold)}
button.primary:hover{background:#f5ce8f}
.login{max-width:420px;width:90vw;margin:clamp(55px,15vh,200px) auto 0;padding:32px 30px}
.login h1{font-size:29px;margin:28px 0 10px}
.login p,.admin p{color:var(--muted);font-size:14px;line-height:1.55}
.login label{display:block;margin:25px 0 7px}
.login input,.login button{width:100%;padding:12px}
.login button{margin-top:14px}
.login .alert{margin:15px 0 0}
.login .setup-return{display:inline-block;margin-top:20px}
.login #hint{margin-top:8px;line-height:1.5}
.login #setup-link{font-size:13px;line-height:1.6;margin-bottom:0}
.login button:focus-visible,.login input:focus-visible{outline:2px solid var(--gold)}
.login small{display:block;color:var(--muted);margin-top:24px}
.exit button{border:0;background:transparent;padding:6px;font-size:13px}
.admin{margin-bottom:40px;padding:18px 22px;overflow-wrap:anywhere}
.admin>summary{color:var(--gold);font-weight:650;font-size:15px}
.admin>summary:after{content:' +';float:right}
.admin[open]>summary:after{content:' –'}
.admin h2,.admin p{margin:12px 0}
.admin form{display:flex;align-items:end;gap:12px;flex-wrap:wrap;margin:15px 0}
.admin section{border-top:1px solid var(--line);padding:8px 0}
.admin label{font-size:13px;display:flex;flex-direction:column;gap:5px;max-width:100%}
.admin label.check{flex-direction:row;align-items:center;align-self:center}
.admin input[type=checkbox]{accent-color:var(--gold)}
.admin b{color:var(--gold)}
@media(max-width:620px){.bar:has(.exit){height:auto;min-height:70px;flex-wrap:wrap;gap:5px;padding:10px 0}.access:has(.exit){gap:8px;flex-wrap:wrap}.login{padding:25px 19px}.admin label,.admin button{width:100%}.admin{padding:14px}}

.owner-nav,.actions,.field-check{display:flex;align-items:center;gap:10px 22px;flex-wrap:wrap}
.owner-nav{margin:22px 0 20px;font-size:14px}.owner-nav a:first-child{margin-right:auto}
.owner-nav a,.admin a,.back,.exit a{color:var(--gold)}
.owner-nav a:hover,.admin a:hover,.back:hover,.exit a:hover{text-decoration:underline}
.admin{margin-bottom:14px}.admin+.period,.admin~.period{padding-top:20px}
.overview h2{font-size:21px}.overview .actions{align-items:end}
.actions form{margin:3px 0}.field-check{font-size:14px;margin:16px 0}
.field-check b{margin-left:6px;color:var(--mint)}
.login code{display:block;color:var(--mint);background:var(--bg);padding:13px 11px;border-radius:8px;font-size:15px;overflow-wrap:anywhere;user-select:all;margin:20px 0}
@media(max-width:620px){.actions form,.actions button{width:100%}.owner-nav{gap:10px;font-size:13px}.overview h2{font-size:18px}.field-check{display:grid;gap:6px}.login h1{font-size:25px}.login .logo{font-size:17px}}
@media print{.owner-nav,.login code,.exit,.admin{display:none!important}}

`;
