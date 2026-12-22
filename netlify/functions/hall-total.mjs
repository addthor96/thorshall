import { getStore } from "@netlify/blobs";
import { createHallTotal } from "../lib/hall-total.mjs";

export default createHallTotal(getStore);
