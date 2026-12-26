import { jsx as rjsx, jsxs as rjsxs } from "react/jsx-runtime";
import { wrap, Fragment } from "./wrap";
export const jsx = (t: any, p: any, k?: any) => rjsx(t, wrap(t, p), k);
export const jsxs = (t: any, p: any, k?: any) => rjsxs(t, wrap(t, p), k);
export { Fragment };
