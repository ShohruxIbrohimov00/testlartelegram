import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
/*
 * Ikki til. Koddagi matnlar o'zbekcha yoziladi, yig'ish paytida lug'atda (i18n/ru.json) bori __t("...") ga
 * aylantiriladi. Foydalanuvchi yozgan ma'lumotlarga (ism, kurs nomi) tegilmaydi: faqat koddagi matnlar.
 *   node i18n/check.mjs — tarjimasi yo'q matnlar ro'yxati
 */
/** Matn bo'lmagan atributlar */
const SKIP_ATTR = /^(className|class|type|variant|size|to|href|src|id|key|role|tone|name|value|mode|kind|target|rel|d|fill|stroke|layoutId|inputMode|autoComplete|accept|viewBox|initial|animate|exit|axis|capture|enterKeyHint|style|tag|status|state|data-.*|aria-(hidden|live|labelledby|controls|modal|orientation|haspopup))$/;
const SKIP_CALL = /^(cn|clsx|cva|navigate|getItem|setItem|removeItem|includes|startsWith|endsWith|indexOf|split|join|querySelector|querySelectorAll|addEventListener|removeEventListener|getContext|createElement|get|matchMedia|useKept|lazy|RegExp|localeCompare|log|warn|go|setParams|closest|dispatchEvent|setProperty|getPropertyValue|post|put|del|request|append)$/;
/** Matnmi: harf bor va inglizcha kod bo'lagi emas */
const WORDY = /[A-Za-z‘’']{2,}/;
export const looksText = (s) => WORDY.test(s.replace(/\{\d+\}/g, "")) &&
    !/^[a-z0-9_./:#?&=%@[\](){},|*+~>-]+$/.test(s.replace(/\{\d+\}/g, "")) &&
    !/(^|\s)(flex|grid|absolute|relative|rounded|text-\[|bg-|px-|py-|w-|h-|mt-|border-|transition|inset-|translate|shadow-|max-w|min-w|color-mix|calc\(|gradient\(|repeat\(|minmax|scale\(|rotate\(|var\(--|\dpx)/.test(s) &&
    !/^([a-z]{2}-[A-Z]{2}|[a-z]+[A-Z]\w*|[A-Z][a-z]+[A-Z]\w*|[A-Z0-9_-]+|use [a-z]+|\S*[{}]\S*=\S*)$/.test(s) &&
    !/^(https?:|mailto:|data:|M\d|rgba?\(|#|\/|\.\/|@\/)/.test(s);
const propName = (n) => (n && (ts.isIdentifier(n) || ts.isStringLiteral(n)) ? n.text : n && ts.isPropertyAccessExpression(n) ? n.name.text : "");
function skipLiteral(node) {
    let n = node;
    let p = node.parent;
    // qavs, ?:, ||, && ichidan chiqib, matn qayerda ishlatilishini topamiz
    while (p && (ts.isParenthesizedExpression(p) || ts.isConditionalExpression(p) || ts.isAsExpression(p) || (ts.isBinaryExpression(p) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.PlusToken].includes(p.operatorToken.kind)))) {
        n = p;
        p = p.parent;
    }
    if (!p)
        return true;
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isExternalModuleReference(p) || ts.isCaseClause(p))
        return true;
    if (ts.isBinaryExpression(p))
        return true; // solishtirish: til ma'lumotni buzmasin
    if (ts.isPropertyAssignment(p) && p.name === n)
        return true;
    if (ts.isPropertyAssignment(p) && SKIP_ATTR.test(propName(p.name)) && propName(p.name) !== "name")
        return true;
    if (ts.isEnumMember(p) || ts.isElementAccessExpression(p) || ts.isPropertySignature(p) || ts.isTaggedTemplateExpression(p))
        return true;
    if (ts.isJsxExpression(p))
        p = p.parent;
    if (ts.isJsxAttribute(p))
        return SKIP_ATTR.test(p.name.getText());
    if ((ts.isCallExpression(p) || ts.isNewExpression(p)) && p.expression !== n)
        return SKIP_CALL.test(propName(p.expression));
    return false;
}
/** JSX matni: React qoidasi bo'yicha qator boshidagi bo'shliqlar olinadi */
function jsxTrim(raw) {
    const lines = raw.split(/\r\n|\n|\r/);
    return lines
        .map((l, i) => {
        let s = l.replace(/\t/g, " ");
        if (i > 0)
            s = s.replace(/^ +/, "");
        if (i < lines.length - 1)
            s = s.replace(/ +$/, "");
        return s;
    })
        .filter(Boolean)
        .join(" ");
}
const ENT = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
const unent = (s) => s.replace(/&\w+;/g, (m) => ENT[m] ?? m);
const hasJsx = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n) || !!ts.forEachChild(n, (c) => hasJsx(c) || undefined);
export function transform(code, file, has) {
    const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const msgs = [];
    let used = false;
    const take = (key, pos) => {
        // Bitta kichik harfli so'z ("bugun", "savol") kod qiymatiga o'xshaydi: faqat lug'atda bo'lsa tarjima qilinadi
        if (!looksText(key) && !has(key))
            return false;
        msgs.push({ key, pos });
        if (!has(key))
            return false;
        used = true;
        return true;
    };
    /** Tugunning o'zgartirilgan matni */
    const out = (node) => {
        const edits = [];
        collect(node, edits, true);
        return apply(node.getStart(sf), node.getEnd(), edits);
    };
    const apply = (from, to, edits) => {
        edits.sort((a, b) => a[0] - b[0]);
        let s = "";
        let at = from;
        for (const [a, b, t] of edits) {
            s += code.slice(at, a) + t;
            at = b;
        }
        return s + code.slice(at, to);
    };
    const children = (kids, edits) => {
        let run = [];
        const flush = () => {
            const list = run;
            run = [];
            if (!list.length)
                return;
            let key = "";
            const args = [];
            for (const k of list) {
                if (ts.isJsxText(k))
                    key += unent(jsxTrim(k.text));
                else if (k.expression && ts.isStringLiteral(k.expression))
                    key += k.expression.text;
                else if (k.expression)
                    key += `{${args.push(k.expression) - 1}}`;
            }
            const lead = key.match(/^\s*/)[0];
            const trail = key.slice(lead.length).match(/\s*$/)[0];
            const core = key.trim();
            const words = list.some((k) => ts.isJsxText(k) && WORDY.test(k.text));
            if (core && words && take(core, list[0].getStart(sf))) {
                const call = args.length ? `__x(${[JSON.stringify(core), ...args.map(out)].join(", ")})` : `__t(${JSON.stringify(core)})`;
                edits.push([list[0].getFullStart(), list[list.length - 1].getEnd(), `${lead ? `{${JSON.stringify(lead)}}` : ""}{${call}}${trail ? `{${JSON.stringify(trail)}}` : ""}`]);
            }
            else
                for (const k of list)
                    if (ts.isJsxExpression(k))
                        collect(k, edits);
        };
        for (const k of kids) {
            if (ts.isJsxText(k))
                run.push(k);
            else if (ts.isJsxExpression(k) && k.expression && !hasJsx(k.expression) && !k.dotDotDotToken)
                run.push(k);
            else {
                flush();
                collect(k, edits);
            }
        }
        flush();
    };
    const collect = (node, edits, self = false) => {
        if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node))
            return;
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
            if (!skipLiteral(node)) {
                const lead = node.text.match(/^\s*/)[0];
                const core = node.text.trim();
                const trail = core ? node.text.slice(lead.length + core.length) : "";
                if (core && take(core, node.getStart(sf))) {
                    const call = [lead && JSON.stringify(lead), `__t(${JSON.stringify(core)})`, trail && JSON.stringify(trail)].filter(Boolean).join(" + ");
                    edits.push([node.getStart(sf), node.getEnd(), ts.isJsxAttribute(node.parent) ? `{${call}}` : lead || trail ? `(${call})` : call]);
                }
            }
            return;
        }
        if (ts.isTemplateExpression(node)) {
            let key = node.head.text;
            node.templateSpans.forEach((s, i) => (key += `{${i}}${s.literal.text}`));
            const lead = key.match(/^\s*/)[0];
            const core = key.trim();
            const trail = key.slice(lead.length + core.length);
            if (!skipLiteral(node) && take(core, node.getStart(sf))) {
                const call = `__t(${[JSON.stringify(core), ...node.templateSpans.map((s) => out(s.expression))].join(", ")})`;
                edits.push([node.getStart(sf), node.getEnd(), lead || trail ? `(${[lead && JSON.stringify(lead), call, trail && JSON.stringify(trail)].filter(Boolean).join(" + ")})` : call]);
                return;
            }
        }
        if (ts.isJsxElement(node)) {
            collect(node.openingElement, edits);
            children(node.children, edits);
            return;
        }
        if (ts.isJsxFragment(node)) {
            children(node.children, edits);
            return;
        }
        void self;
        ts.forEachChild(node, (c) => collect(c, edits));
    };
    const edits = [];
    collect(sf, edits);
    return { code: used ? `import { __t, __x } from "@/lib/i18n";${apply(0, code.length, edits)}` : code, msgs, used };
}
export function i18n() {
    const dir = path.resolve(import.meta.dirname, "..");
    const dictFile = path.join(dir, "i18n/ru.json");
    let dict = {};
    const load = () => (dict = JSON.parse(fs.readFileSync(dictFile, "utf8")));
    return {
        name: "testai-i18n",
        enforce: "pre",
        buildStart: load,
        transform(code, id) {
            const f = id.split("?")[0];
            if (!f.startsWith(path.join(dir, "src")) || !/\.tsx?$/.test(f) || f.endsWith("lib/i18n.ts"))
                return null;
            const r = transform(code, f, (k) => k in dict);
            return r.used ? { code: r.code, map: null } : null;
        },
    };
}
