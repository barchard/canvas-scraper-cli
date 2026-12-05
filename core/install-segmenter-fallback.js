// Side-effect entry injected first into the bundle by build.mjs.
// See intl-segmenter-shim.js for why.
import { installSegmenterFallback } from "./intl-segmenter-shim.js";

installSegmenterFallback();
