'use strict';
// This sheet is sent only with authenticated management pages.
module.exports=String.raw`
:root{--bg:#0d1015;--panel:#171c23;--line:#2b323b;--gold:#f2c383;--muted:#aab3c0}
body{background:radial-gradient(ellipse at 29% 0,#1a202850,transparent 55%),var(--bg)}
header{background:#101318}
.bar{min-height:72px}
.logo{font-size:23px;gap:11px}
.logo-mark{width:44px;height:44px}
.logo-mark svg{width:31px;height:31px}
.descriptor{font-size:13px}
.access{gap:20px}
.access a,.tools,.campaign,.name,.sections,.sections a,.action,button,.state,.period-tools,.editor summary,.facts>div,.tick{display:flex;align-items:center}
.access a{gap:7px;color:#c4cbd5;min-height:40px}
.access a:hover,.sections a:hover{color:white}
.access .icon{width:16px}
.campaign,.period-tools,.facts>div{justify-content:space-between}
.campaign,.name,.tools,.period-tools{flex-wrap:wrap}
.campaign{margin:32px 0 15px;gap:18px}
.name{gap:14px}
.name h1{font-size:clamp(28px,3vw,35px);font-weight:650}
.state{flex:none;font-size:12px;gap:7px;color:var(--gold);border:1px solid #53432f;background:#28231d;border-radius:25px;padding:4px 10px;font-weight:550}
.state:before{content:"";width:6px;height:6px;background:currentColor;border-radius:50%}
.state.good{color:var(--mint);border-color:#30534a;background:#162c27}
.tools{gap:10px}
.action,button{justify-content:center;min-height:39px;font-size:13px;gap:8px;line-height:1.3;padding:10px 15px;border:1px solid #353e49;color:#e4e8ed;background:#191e25;font-weight:550;border-radius:9px;white-space:nowrap}
.action:hover,button:hover{background:#212933;border-color:#515d6b}
button.primary{background:linear-gradient(#f7ce93,#eabb73);border-color:#f7ce93;color:#241805}
button.danger{background:#2c1c1e;color:var(--red);border-color:#604041}
button.danger:hover{background:#422629}
.tools .icon{height:16px;width:16px}
.tools .action .icon{color:var(--gold)}
.sections{gap:30px;border-bottom:1px solid var(--line)}
.sections a{position:relative;min-height:54px;gap:8px;color:var(--muted);font-size:14px;font-weight:550}
.sections .small{display:none}
.sections .icon{width:17px;height:17px}
.workspace:not(:has(>.pane:target)) #jump-overview,.workspace:has(#overview:target) #jump-overview,
.workspace:has(#access:target) #jump-access,.workspace:has(#trial:target) #jump-trial,
.workspace:has(#checks:target) #jump-checks,.workspace:has(#statements:target) #jump-statements,
.workspace:has(#banner:target) #jump-banner{
 color:var(--gold);box-shadow:0 2px var(--gold)
}
.pane,.period{scroll-margin-top:320px}
.pane:focus{outline:none}
.pane:not(#overview){display:none;padding:26px 0 40px;grid-template-columns:1.25fr 1fr;gap:20px;align-items:start}
.pane:not(#overview):target{display:grid}
.workspace:has(>.pane:not(#overview):target) #overview{display:none}
#statements .editor{grid-column:1/-1}
.period-tools{gap:14px;padding:21px 0}
.period-tools .stamp{margin:0;font-size:13px}
.period-label{padding:4px 0;border:0;background:transparent;font-size:15px;color:#e3e8ef}
.period-label .icon{color:var(--gold);width:18px;height:18px}
.period:target,.period:last-of-type{display:flex;flex-direction:column}
.period:target~.period:last-of-type{display:none}
.period-tools{order:-3}
.period>.alert{order:-2;width:100%;margin:0 0 18px}
.activity{order:-1;margin:0 0 18px}
.activity h2,.volume h2{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.metrics,.panel{border-radius:14px}
.metrics{padding:19px 0;background:linear-gradient(110deg,#191e25,#161a20)}
.metrics div{padding:0 25px}
.metrics .icon{color:#debb88}
.metrics dd{font-size:26px;margin:8px 0 0;letter-spacing:-.6px;font-weight:600}
.metrics dt{color:#b9c2ce}
.earnings{min-height:244px}
.earnings .interior{padding:23px 24px 18px}
.earnings .big.waiting{font-size:clamp(26px,2.6vw,34px);margin:27px 0 10px}
.earnings .explain{line-height:1.5}
.earnings .ridge{bottom:65px}
.trial-link{color:var(--gold);font-weight:550}
.trial-link:hover{text-decoration:underline}
.trial-link .icon:last-child{margin-left:auto;transform:rotate(-90deg)}
.earnings .awaiting{margin:0 24px;padding:17px 0 20px}
.trend{padding:23px 24px 17px}
.volume,.history{margin-top:18px}
.history{background:#151a20}
.history summary{min-height:54px}
.workspace footer{padding:16px 1px 26px}
.editor{min-width:0;padding:25px 27px;overflow-wrap:anywhere}
.editor h2{font-size:18px;margin-bottom:14px;gap:10px}
.editor h2 .state,.bill .state{margin-left:auto}
.editor p,.editor ol{font-size:14px;line-height:1.58;color:var(--muted)}
.editor p+p{margin-top:9px}
.editor a:not(.action),.alert a{color:var(--gold);text-decoration:underline;text-underline-offset:3px}
.editor a.action{display:inline-flex;margin-top:20px}
.editor ol{padding-left:20px;margin:16px 0 0}
.editor li{padding:3px 0 6px 5px}
.editor li::marker{font-weight:600;color:var(--gold)}
.editor .address{border-radius:9px;border:1px solid #2e3741;background:#10141a;margin:20px 0;padding:14px 17px}
.address span{display:block;font-size:12px;color:var(--muted);margin-bottom:6px}
.address a{font-size:14px}
.address .icon{display:inline-block;width:15px;height:15px;vertical-align:middle}
.facts{margin:19px 0 0}
.facts>div{padding:14px 0;gap:12px;border-top:1px solid var(--line)}
.facts div:last-child{padding-bottom:2px}
.facts dd{font-size:14px;font-weight:580;text-align:right}
.facts+.facts,.facts+p{margin-top:18px}
.editor form{display:grid;justify-items:start;gap:19px;margin-top:20px}
.editor .tools form{margin:0}
.editor label{font-size:14px;max-width:100%;color:#ced6df}
.editor input:not([type=checkbox]){display:block;width:100%;min-width:0;min-height:42px;margin-top:7px;color:white;font-size:15px;background:#0f1319;border-color:#36404c}
.editor input:read-only{color:var(--muted)}
.tick{gap:10px;cursor:pointer}
.tick input{width:18px;height:18px;margin:0;accent-color:var(--gold);flex:none}
.editor button{min-height:42px}
.editor details{border-top:1px solid var(--line);margin-top:18px}
.editor summary{gap:11px;font-weight:550;font-size:15px;padding:17px 0 0;min-height:43px}
.editor summary:hover,.editor summary .icon{color:var(--gold)}
.editor summary .icon{margin-left:auto}
.editor details[open]>summary{padding-bottom:14px}
.editor details[open] details:not([open]) summary .icon{transform:none}
.editor .manage .tools,.editor .invite-tools{margin-top:18px}
.editor .manual-option{margin-top:22px;padding-top:18px;border-top:1px solid var(--line)}
.editor .manual-option form{margin-top:10px}
#access .address:last-child{margin-bottom:0}
#access .address p{margin-top:6px;font-size:13px}
#access .address a{overflow-wrap:anywhere}
.editor .bill>summary .icon{margin-left:4px}
.bill small{display:block;color:var(--muted);font-size:12px;margin-top:4px;font-weight:400}
.bill-body{border:1px solid var(--line);background:#11161c;padding:19px 21px;border-radius:10px}
.bill-body .facts{max-width:650px}
.input-pair{display:grid;grid-template-columns:1fr 1fr;gap:14px;width:min(100%,620px)}
.workspace #banner:target{grid-template-columns:minmax(0,1fr) 354px;gap:18px}
#banner>.editor,.proof-intro,.proof-bottom{grid-column:1/-1}
.proof-intro h2{font-size:20px;gap:14px}
.proof-intro p{margin:9px 0 2px;color:var(--muted);font-size:14px}
.ad-proof{margin:0;min-width:0;padding:16px}
.ad-proof figcaption,.check-link,.proof-bottom{display:flex;align-items:center;gap:9px}
.ad-proof figcaption{font-size:15px;font-weight:600;margin:0 1px 15px}
.ad-proof figcaption span{color:var(--muted);font-size:13px;font-weight:400;margin-left:auto}
.ad-proof .icon,.check-link{color:var(--gold)}
.ad-stage{min-height:100px;display:grid;place-items:center;grid-template-columns:minmax(0,1fr)}
.ad-stage a{display:block;max-width:100%;border-radius:4px;overflow:hidden}
.ad-stage a:hover,.ad-stage a:focus-visible{outline:2px solid var(--gold);outline-offset:3px}
.ad-stage img{display:block;max-width:100%;height:auto}
.proof-bottom{justify-content:space-between;flex-wrap:wrap;gap:16px;align-items:flex-start}
.check-link{min-height:39px;font-size:14px;font-weight:550}
.check-link:hover{text-decoration:underline}
.check-link .icon:last-child{width:15px;transform:rotate(-90deg)}
.editor.change-art{padding:0;background:none;border:0}
.change-art>summary{min-height:39px;padding:0;color:var(--muted);font-size:14px}
.editor.change-art[open]{width:100%;padding:20px;border:1px solid var(--line);background:var(--panel)}
.artwork-form label,.artwork-form .input-pair{min-width:0;width:100%}
.artwork-form input[type=file]{height:auto;cursor:pointer}
.artwork-form input::file-selector-button{border:0;border-radius:5px;padding:5px 8px;color:var(--gold);background:#2b3038;margin-right:10px}
@media(max-width:1119px){
 .workspace #banner:target{grid-template-columns:minmax(0,1fr)}
 .ad-proof{width:100%;max-width:762px}
 .ad-proof:last-of-type{max-width:354px}
 .sections{gap:18px}
}
@media(max-width:960px){
 .campaign{margin-top:25px}
 .sections{gap:20px}.sections a{font-size:13px}
 .metrics div{padding:0 15px}
 .metrics dd{font-size:23px}
 .editor{padding:20px}
 .earnings .big.waiting{font-size:26px}
 .earnings .awaiting{margin:0 19px}
 .earnings .interior{padding:20px}
 .pane:not(#overview){grid-template-columns:1fr 1fr;gap:14px}
}
@media(max-width:800px){
 .bar{min-height:64px}.logo{font-size:19px}.logo-mark{width:38px;height:38px}
 .logo-mark svg{width:26px;height:26px}
 .sections{gap:0;justify-content:space-between}
 .sections .icon{display:none}
 .metrics{padding:0 15px}
 .metrics div,.metrics div+div,.metrics div:nth-child(n+4){padding:14px 3px}
 .metrics dd{font-size:22px}
 .stripe{margin-top:14px}
 .activity{margin:0 0 14px}
 .earnings{min-height:0}.earnings .big.waiting{margin-top:17px}
 .earnings .awaiting{padding:14px 0 16px}
 .pane:not(#overview){grid-template-columns:1fr;padding-top:19px}
 .period-tools{padding:16px 0}
 .period-tools .stamp{font-size:12px}
 .tools{gap:8px}
 .tools .action,.tools button{padding:9px 12px;min-height:40px}
 .campaign{gap:14px;margin-bottom:10px}
}
@media(max-width:620px){
 .logo{font-size:17px;gap:7px}
 .access{gap:14px;font-size:12px}.access a{gap:4px}
 .access .icon{width:14px}
 .tools .action,.tools button{font-size:12px;gap:6px;padding:9px}
 .campaign .tools{width:100%}
 .campaign .tools>*{flex:1 1 auto}
 .tools button{width:100%}
 .name{gap:9px}
 .name h1{font-size:clamp(21px,6.5vw,28px)}
 .state{font-size:11px;padding:4px 8px;gap:5px}
 .campaign{margin:20px 0 11px}
 .sections{align-items:stretch}
 .sections a{min-height:63px;flex-direction:column;justify-content:center;gap:5px;font-size:12px}
 .sections .icon,.sections .small{display:block}
 .sections .wide{display:none}
 .period-tools{gap:7px;padding:14px 0}
 .period-label{font-size:13px;gap:7px}
 .period-label .icon{width:15px;height:15px}
 .period-tools .stamp{font-size:11.5px;gap:5px}
 .period-tools .tabs{width:100%}
 .period-tools .tabs a{font-size:11px}
 .metrics{padding:0}.metrics div,.metrics div+div,.metrics div:nth-child(n+4){padding:15px 14px}
 .metrics dd{margin-top:6px;font-size:21px}
 .earnings .interior,.trend,.editor{padding:17px}
 .earnings .awaiting{margin:0 17px}
 .earnings .explain{max-width:100%}
 .volume .metrics div:last-child dd{margin-top:0}
 .history{margin-top:14px}
 .editor h2{font-size:16px}
 .editor p,.editor label,.editor ol,.editor button{font-size:13px}
 .editor summary{font-size:13px;gap:5px}
 .editor .bill small{font-size:11px}
 .bill-body{padding:14px}
 .input-pair{grid-template-columns:1fr}
 .editor form,.editor form button,.editor label,.editor .tools form{width:100%}
 .editor .tools button{font-size:13px}
 .editor input:not([type=checkbox]){font-size:16px}
 .facts dd{font-size:13px}
}
@media(max-width:385px){
 .access .icon,.campaign .tools .icon{display:none}
 .access{gap:12px}.sections a{font-size:11px}
 .metrics div,.metrics div+div,.metrics div:nth-child(n+4){padding:13px 11px}
 .earnings .big.waiting{font-size:24px}
}
@media(max-width:530px){
 .sections{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 5px}
 .sections a{min-height:46px;flex-direction:row;font-size:12px;gap:6px}
 .proof-intro p{font-size:13px;line-height:1.55}
 .ad-proof{padding:11px}
 .ad-stage{min-height:0}
 .proof-bottom{gap:5px}
}
@media(min-width:801px) and (max-width:920px){.sections{gap:15px}.sections .icon{width:15px}.sections a{gap:5px}}
@media print{
 .bar .access,.sections,.campaign .tools,.workspace .pane:not(#overview),.workspace .alert{display:none!important}
 .workspace #overview{display:block!important}
 .period-tools{padding:10px 0}
 .metrics{padding:12px 0;background:none}
 .campaign{margin:12px 0}
}
`;
