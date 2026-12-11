"use strict";

// This registry is the allowlist for private partner reports. Campaign IDs are
// never accepted from a browser. Add future numbered partners here after setup.
const partners = Object.freeze({
  t1: Object.freeze({
    code: "t1",
    name: "Motion review Agency",
    campaignId: "130933",
    landingPath: "/t1",
    dashboardPath: "/t1-dashboard",
    campaignUrl: "https://playrainbet.com/t5cni9vfb"
  }),
  t2: Object.freeze({
    code: "t2",
    name: "Swagat Nayak",
    campaignId: "150649",
    landingPath: "/t2",
    dashboardPath: "/t2-dashboard",
    campaignUrl: "https://playrainbet.com/tggbn1yfr"
  }),
  t3: Object.freeze({
    code: "t3",
    name: "Vinod Nampally",
    campaignId: "89590",
    landingPath: "/t3",
    dashboardPath: "/t3-dashboard",
    campaignUrl: "https://playrainbet.com/twf35cati"
  }),
  t4: Object.freeze({
    code: "t4",
    name: "Haffiz Pareed",
    campaignId: "178627",
    landingPath: "/t4",
    dashboardPath: "/t4-dashboard",
    campaignUrl: "https://playrainbet.com/tmvh9nqaf"
  }),
  t5: Object.freeze({
    code: "t5",
    name: "Rahul Sharma",
    campaignId: "181157",
    landingPath: "/t5",
    dashboardPath: "/t5-dashboard",
    campaignUrl: "https://playrainbet.com/tgwmh9npi"
  }),
  t6: Object.freeze({
    code: "t6",
    name: "Onyenankeya George",
    campaignId: "181558",
    landingPath: "/t6",
    dashboardPath: "/t6-dashboard",
    campaignUrl: "https://playrainbet.com/tw9inoehu"
  })
});

function getPartner(code) {
  const key = String(code || "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(partners, key) ? partners[key] : null;
}

module.exports = { partners, getPartner };
