/**
 * BugBuddy HTML/CSS Static Linter
 * Detects invalid HTML, deprecated tags, box-model overflow, flex/grid % + gap overflow,
 * and style/layout suggestions without treating valid previews as fatal runtime errors.
 *
 * Finding shape:
 * { id, severity: 'warning' | 'suggestion', category, line, title, message, fix }
 */
(function (global) {
  'use strict';

  const VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr'
  ]);

  const DEPRECATED_TAGS = {
    marquee: 'CSS @keyframes animation (transform: translateX) use karo instead of <marquee>.',
    center: 'CSS text-align: center ya display: flex; justify-content: center; use karo.',
    font: 'CSS color, font-family aur font-size properties use karo instead of <font>.',
    blink: 'Deprecated <blink> tag remove karo; subtle CSS animation use karo agar zaroori ho.',
    big: 'CSS font-size (e.g. 1.25rem) use karo instead of <big>.',
    strike: '<s> ya <del> tag, ya CSS text-decoration: line-through; use karo.',
    tt: '<code> tag ya font-family: monospace; use karo instead of <tt>.',
    frame: 'Modern responsive layout (flex/grid) use karo instead of <frame>.',
    frameset: 'Modern HTML5 structure use karo instead of <frameset>.',
    acronym: '<abbr title="..."> tag use karo instead of <acronym>.'
  };

  function maskPreservingNewlines(text) {
    return String(text || '').replace(/[^\n]/g, ' ');
  }

  function stripHtmlComments(src) {
    return String(src || '').replace(/<!--[\s\S]*?-->/g, (m) => maskPreservingNewlines(m));
  }

  function stripCssComments(src) {
    return String(src || '').replace(/\/\*[\s\S]*?\*\//g, (m) => maskPreservingNewlines(m));
  }

  function lineAt(src, index) {
    if (!index || index <= 0) return 1;
    let lines = 1;
    for (let i = 0; i < index && i < src.length; i++) {
      if (src.charCodeAt(i) === 10) lines += 1;
    }
    return lines;
  }

  function parseDecls(bodyText) {
    const decls = {};
    const parts = String(bodyText || '').split(';');
    for (const part of parts) {
      const idx = part.indexOf(':');
      if (idx === -1) continue;
      const prop = part.slice(0, idx).trim().toLowerCase();
      const val = part.slice(idx + 1).trim();
      if (prop) {
        decls[prop] = val;
      }
    }
    return decls;
  }

  function isZeroCssVal(v) {
    if (!v) return true;
    const clean = String(v).trim().toLowerCase();
    if (clean === '0' || clean === 'none' || clean === 'auto' || clean === 'initial' || clean === 'inherit') {
      return true;
    }
    return /^0+(?:\.0+)?(?:px|em|rem|%|vw|vh|vmin|vmax|ch|pt)?$/.test(clean);
  }

  function hasNonZeroHorizontalPadding(decls) {
    if (decls['padding-left'] && !isZeroCssVal(decls['padding-left'])) return true;
    if (decls['padding-right'] && !isZeroCssVal(decls['padding-right'])) return true;
    if (decls['padding-inline'] && !isZeroCssVal(decls['padding-inline'])) return true;
    if (decls['padding-inline-start'] && !isZeroCssVal(decls['padding-inline-start'])) return true;
    if (decls['padding-inline-end'] && !isZeroCssVal(decls['padding-inline-end'])) return true;
    if (decls.padding) {
      const tokens = decls.padding.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 1) return !isZeroCssVal(tokens[0]);
      if (tokens.length === 2 || tokens.length === 3) return !isZeroCssVal(tokens[1]);
      if (tokens.length >= 4) return !isZeroCssVal(tokens[1]) || !isZeroCssVal(tokens[3]);
    }
    return false;
  }

  function hasNonZeroBorderSide(val) {
    if (!val) return false;
    const clean = String(val).trim().toLowerCase();
    if (clean === 'none' || clean === 'hidden' || isZeroCssVal(clean)) return false;
    const tokens = clean.split(/\s+/);
    if (tokens.includes('none') || tokens.includes('hidden')) return false;
    if (tokens.length === 1 && isZeroCssVal(tokens[0])) return false;
    // Check if explicit 0px width is first token
    if (/^0+(?:\.0+)?(?:px|em|rem)?$/.test(tokens[0])) return false;
    return true;
  }

  function hasNonZeroHorizontalBorder(decls) {
    if (hasNonZeroBorderSide(decls['border-left'])) return true;
    if (hasNonZeroBorderSide(decls['border-right'])) return true;
    if (hasNonZeroBorderSide(decls.border)) return true;
    if (decls['border-left-width'] && !isZeroCssVal(decls['border-left-width'])) return true;
    if (decls['border-right-width'] && !isZeroCssVal(decls['border-right-width'])) return true;
    if (decls['border-width']) {
      const tokens = decls['border-width'].trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 1) return !isZeroCssVal(tokens[0]);
      if (tokens.length === 2 || tokens.length === 3) return !isZeroCssVal(tokens[1]);
      if (tokens.length >= 4) return !isZeroCssVal(tokens[1]) || !isZeroCssVal(tokens[3]);
    }
    return false;
  }

  function hasNonZeroGap(decls) {
    if (decls['column-gap'] && !isZeroCssVal(decls['column-gap'])) return true;
    if (decls.gap) {
      const tokens = decls.gap.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 1) return !isZeroCssVal(tokens[0]);
      if (tokens.length >= 2) return !isZeroCssVal(tokens[1]);
    }
    return false;
  }

  function extractPercentWidth(decls) {
    const raw = decls['flex-basis'] || decls.width || '';
    const m = String(raw).trim().match(/^(\d+(?:\.\d+)?)%$/);
    return m ? parseFloat(m[1]) : null;
  }

  function extractCssRulesFromBlocks(cssBlocks) {
    const rules = [];
    for (const block of cssBlocks) {
      const cleanCss = stripCssComments(block.css);
      const baseLine = block.startLine || 1;
      // Match simple CSS rule blocks outside @keyframes / @media wrappers gracefully
      const ruleRe = /([^{}@]+)\{([^{}]*)\}/g;
      let match;
      while ((match = ruleRe.exec(cleanCss)) !== null) {
        const rawSel = match[1];
        const selectorText = rawSel.trim();
        if (!selectorText || selectorText.startsWith('@')) continue;
        const bodyText = match[2];
        const decls = parseDecls(bodyText);
        if (Object.keys(decls).length === 0) continue;
        const leadingOffset = rawSel.length - rawSel.trimStart().length;
        const line = baseLine + lineAt(cleanCss, match.index + leadingOffset) - 1;
        rules.push({
          selector: selectorText,
          decls,
          line
        });
      }
    }
    return rules;
  }

  function parseAttributes(attrString) {
    const attrs = {};
    const attrRe = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = attrRe.exec(attrString || '')) !== null) {
      const name = m[1].toLowerCase();
      const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
      attrs[name] = val;
    }
    return attrs;
  }

  function selectorMatchesElement(selector, node) {
    const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const sel of parts) {
      // Check rightmost simple selector segment (after descendant/child combinators)
      const segs = sel.trim().split(/[\s>+~]+/);
      const tail = segs[segs.length - 1] || '';
      if (!tail || tail.startsWith(':')) continue;

      let matchesTail = false;
      const simpleClean = tail.replace(/:[:a-zA-Z0-9_-]+(?:\([^)]*\))?/g, '');
      if (simpleClean === '*') {
        matchesTail = true;
      } else {
        const idMatch = simpleClean.match(/#([a-zA-Z0-9_-]+)/);
        const classMatches = [...simpleClean.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((x) => x[1]);
        const tagMatch = simpleClean.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);

        matchesTail = true;
        if (tagMatch && tagMatch[1].toLowerCase() !== node.tag) matchesTail = false;
        if (matchesTail && idMatch && node.attrs.id !== idMatch[1]) matchesTail = false;
        if (matchesTail && classMatches.length > 0) {
          for (const cls of classMatches) {
            if (!node.classes.includes(cls)) {
              matchesTail = false;
              break;
            }
          }
        }
        if (!tagMatch && !idMatch && classMatches.length === 0) matchesTail = false;
      }

      if (!matchesTail) continue;

      // If parent combinator exists (e.g. .row > div or .row .col), check ancestor match
      if (segs.length >= 2) {
        const prev = segs[segs.length - 2].replace(/:[:a-zA-Z0-9_-]+(?:\([^)]*\))?/g, '');
        let anc = node.parent;
        let foundAnc = false;
        while (anc && anc.tag !== '#root') {
          if (selectorMatchesElement(prev, anc)) {
            foundAnc = true;
            break;
          }
          anc = anc.parent;
        }
        if (!foundAnc) continue;
      }
      return true;
    }
    return false;
  }

  function analyzeHtmlAndDom(rawCode, tone) {
    const isEn = tone === 'english';
    const findings = [];
    const seenIds = new Map();
    const cssBlocks = [];
    const noComments = stripHtmlComments(rawCode);
    const hasHtmlTag = /<html[\s>]/i.test(noComments);
    const hasDoctype = /<!doctype\s+html/i.test(noComments);

    if (hasHtmlTag && !hasDoctype) {
      findings.push({
        id: 'missing-doctype',
        severity: 'suggestion',
        category: 'HTML Standard',
        line: 1,
        title: isEn ? 'Missing <!DOCTYPE html>' : '<!DOCTYPE html> missing hai',
        message: isEn
          ? 'Document has <html> without <!DOCTYPE html>, which can trigger browser quirks mode sizing.'
          : '<html> ke upar <!DOCTYPE html> nahi hai — bina iske browser quirks mode mein layout alag dikha sakta hai.',
        fix: isEn ? 'Add <!DOCTYPE html> on line 1.' : 'Line 1 par <!DOCTYPE html> add karo.'
      });
    }

    const root = { tag: '#root', attrs: {}, classes: [], parent: null, children: [], inlineDecls: {}, line: 1 };
    const stack = [root];
    let inlineStyleCount = 0;

    // Mask <script> interiors so `<` inside JS doesn't trigger fake HTML tag warnings;
    // collect <style> blocks with accurate start lines.
    const styleBlockRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    let styleMatch;
    while ((styleMatch = styleBlockRe.exec(noComments)) !== null) {
      const tagEndOffset = noComments.indexOf('>', styleMatch.index) + 1;
      cssBlocks.push({
        css: styleMatch[1],
        startLine: lineAt(noComments, tagEndOffset)
      });
    }

    const maskedForHtmlScan = noComments
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (m) => {
        const openEnd = m.indexOf('>') + 1;
        const closeStart = m.toLowerCase().lastIndexOf('</script');
        return m.slice(0, openEnd) + maskPreservingNewlines(m.slice(openEnd, closeStart)) + m.slice(closeStart);
      })
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (m) => {
        const openEnd = m.indexOf('>') + 1;
        const closeStart = m.toLowerCase().lastIndexOf('</style');
        return m.slice(0, openEnd) + maskPreservingNewlines(m.slice(openEnd, closeStart)) + m.slice(closeStart);
      });

    const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b([^<>]*?)(\/?)>/g;
    let tagMatch;
    while ((tagMatch = tagRe.exec(maskedForHtmlScan)) !== null) {
      const isClosing = tagMatch[1] === '/';
      const tagName = tagMatch[2].toLowerCase();
      const attrRaw = tagMatch[3] || '';
      const selfCloseSlash = tagMatch[4] === '/';
      const line = lineAt(maskedForHtmlScan, tagMatch.index);

      if (isClosing) {
        if (VOID_TAGS.has(tagName)) {
          findings.push({
            id: `void-closing-${tagName}-${line}`,
            severity: 'warning',
            category: 'Invalid HTML',
            line,
            title: isEn ? `Invalid </${tagName}> closing tag` : `Invalid </${tagName}> closing tag`,
            message: isEn
              ? `<${tagName}> is a void (self-closing) HTML element and must not have a closing </${tagName}> tag.`
              : `<${tagName}> ek void (self-closing) tag hai — iska closing </${tagName}> tag invalid HTML hai.`,
            fix: isEn
              ? `Remove </${tagName}> and write only <${tagName}>.`
              : `</${tagName}> hata kar sirf <${tagName}> likho.`
          });
          continue;
        }

        // Pop matching open tag from stack
        let foundIdx = -1;
        for (let s = stack.length - 1; s >= 1; s--) {
          if (stack[s].tag === tagName) {
            foundIdx = s;
            break;
          }
        }
        if (foundIdx === -1) {
          findings.push({
            id: `extra-close-${tagName}-${line}`,
            severity: 'warning',
            category: 'HTML Structure',
            line,
            title: isEn ? `Unexpected </${tagName}> tag` : `Bina open kiye </${tagName}> mila`,
            message: isEn
              ? `Found closing </${tagName}> with no matching opening <${tagName}> tag.`
              : `Closing </${tagName}> mila lekin iska matching opening <${tagName}> nahi hai.`,
            fix: isEn ? `Check tag nesting or remove stray </${tagName}>.` : `Tag nesting check karo ya extra </${tagName}> hatao.`
          });
        } else {
          if (foundIdx < stack.length - 1) {
            const unclosed = stack[stack.length - 1];
            findings.push({
              id: `unclosed-nested-${unclosed.tag}-${unclosed.line}`,
              severity: 'warning',
              category: 'HTML Structure',
              line: unclosed.line,
              title: isEn ? `Unclosed <${unclosed.tag}> tag` : `<${unclosed.tag}> close nahi hua`,
              message: isEn
                ? `<${unclosed.tag}> opened on line ${unclosed.line} was not closed before </${tagName}> on line ${line}.`
                : `Line ${unclosed.line} par khula <${unclosed.tag}>, line ${line} ke </${tagName}> se pehle close nahi hua.`,
              fix: isEn
                ? `Add </${unclosed.tag}> before </${tagName}>.`
                : `</${tagName}> se pehle </${unclosed.tag}> add karo.`
            });
          }
          stack.length = foundIdx;
        }
        continue;
      }

      // Opening tag
      const attrs = parseAttributes(attrRaw);
      if (DEPRECATED_TAGS[tagName]) {
        findings.push({
          id: `deprecated-${tagName}-${line}`,
          severity: 'warning',
          category: 'Deprecated HTML',
          line,
          title: isEn ? `Deprecated <${tagName}> tag` : `Deprecated <${tagName}> tag`,
          message: isEn
            ? `<${tagName}> is obsolete/deprecated in modern HTML and causes accessibility and responsive layout issues.`
            : `<${tagName}> modern HTML mein deprecated/obsolete hai aur mobile layout / accessibility issues banata hai.`,
          fix: DEPRECATED_TAGS[tagName]
        });
      }

      if (tagName === 'img' && attrs.alt === undefined) {
        findings.push({
          id: `img-alt-${line}`,
          severity: 'suggestion',
          category: 'Accessibility',
          line,
          title: isEn ? '<img> missing alt attribute' : '<img> mein alt attribute missing hai',
          message: isEn
            ? 'Adding descriptive alt text helps screen readers and shows fallback info if image fails to load.'
            : '<img> par alt="..." likhne se accessibility better hoti hai aur image load na ho toh fallback text dikhta hai.',
          fix: '<img> par alt="description" add karo.'
        });
      }

      if (attrs.id) {
        if (seenIds.has(attrs.id)) {
          findings.push({
            id: `dup-id-${attrs.id}-${line}`,
            severity: 'warning',
            category: 'Invalid HTML',
            line,
            title: isEn ? `Duplicate id="${attrs.id}"` : `Duplicate id="${attrs.id}"`,
            message: isEn
              ? `ID "${attrs.id}" is already used on line ${seenIds.get(attrs.id)}. HTML IDs must be unique.`
              : `id="${attrs.id}" pehle hi line ${seenIds.get(attrs.id)} par use ho chuka hai. Har ID unique honi chahiye.`,
            fix: isEn ? 'Use a class instead of repeating the same id.' : 'Repeat karne ke liye id ke bajay class use karo.'
          });
        } else {
          seenIds.set(attrs.id, line);
        }
      }

      const inlineDecls = attrs.style ? parseDecls(attrs.style) : {};
      if (attrs.style) inlineStyleCount += 1;

      const node = {
        tag: tagName,
        attrs,
        classes: String(attrs.class || '').trim().split(/\s+/).filter(Boolean),
        parent: stack[stack.length - 1],
        children: [],
        inlineDecls,
        line
      };
      stack[stack.length - 1].children.push(node);

      if (!VOID_TAGS.has(tagName) && !selfCloseSlash) {
        stack.push(node);
      }
    }

    // Any unclosed tags left at EOF (skip root and implicit html/body if snippet)
    for (let s = stack.length - 1; s >= 1; s--) {
      const rem = stack[s];
      findings.push({
        id: `unclosed-eof-${rem.tag}-${rem.line}`,
        severity: 'warning',
        category: 'HTML Structure',
        line: rem.line,
        title: isEn ? `Unclosed <${rem.tag}> tag` : `<${rem.tag}> tag close nahi hua`,
        message: isEn
          ? `<${rem.tag}> opened on line ${rem.line} has no closing </${rem.tag}> tag.`
          : `Line ${rem.line} par <${rem.tag}> khula hai par end tak close nahi hua.`,
        fix: `End mein </${rem.tag}> add karo.`
      });
    }

    if (inlineStyleCount >= 3) {
      findings.push({
        id: 'inline-styles-suggestion',
        severity: 'suggestion',
        category: 'CSS Cleanliness',
        line: 1,
        title: isEn ? 'Multiple inline style="" attributes' : 'Multiple inline style="" attributes use hue hain',
        message: isEn
          ? `Found ${inlineStyleCount} inline style attributes. Moving styles into CSS classes makes responsive fixes easier.`
          : `${inlineStyleCount} tags par inline style="..." laga hai. Inhe <style> CSS classes mein rakhna clean aur maintainable rehta hai.`,
        fix: 'Repeated styles ko <style> classes mein shift karo.'
      });
    }

    // Fallback: if user pasted pure CSS with no <style> tag and no HTML tags
    if (cssBlocks.length === 0 && !/<[a-zA-Z][\s\S]*>/.test(noComments) && /\{[^}]*:[^}]*\}/.test(noComments)) {
      cssBlocks.push({ css: noComments, startLine: 1 });
    }

    return { findings, cssBlocks, root };
  }

  function analyzeCssAndLayout(cssBlocks, root, tone) {
    const isEn = tone === 'english';
    const findings = [];
    const rules = extractCssRulesFromBlocks(cssBlocks);

    let hasGlobalBorderBox = false;
    for (const r of rules) {
      const sels = r.selector.split(',').map((s) => s.trim());
      if (sels.some((s) => s === '*' || s === '*::before' || s === 'html') &&
          String(r.decls['box-sizing'] || '').toLowerCase() === 'border-box') {
        hasGlobalBorderBox = true;
        break;
      }
    }

    let flaggedBoxOverflow = false;
    let hasPaddedSizedBox = false;

    for (const r of rules) {
      const widthVal = String(r.decls.width || '').trim().toLowerCase();
      const boxSizing = String(r.decls['box-sizing'] || '').trim().toLowerCase();
      const hasBorderBox = boxSizing === 'border-box' || hasGlobalBorderBox;
      const hasHPad = hasNonZeroHorizontalPadding(r.decls);
      const hasHBorder = hasNonZeroHorizontalBorder(r.decls);

      if (widthVal === '100vw') {
        findings.push({
          id: `css-100vw-${r.line}`,
          severity: 'warning',
          category: 'Layout Overflow',
          line: r.line,
          title: isEn ? `${r.selector}: width: 100vw overflow risk` : `${r.selector} mein width: 100vw overflow kar sakta hai`,
          message: isEn
            ? '100vw includes the vertical scrollbar width on desktop browsers, causing horizontal overflow.'
            : '100vw vertical scrollbar ki width bhi count karta hai, jisse side scroll aata hai.',
          fix: 'width: 100vw; ki jagah width: 100%; use karo.'
        });
      }

      if (/^100(\.0+)?%$/.test(widthVal) && (hasHPad || hasHBorder)) {
        hasPaddedSizedBox = true;
        if (!hasBorderBox) {
          flaggedBoxOverflow = true;
          findings.push({
            id: `css-box-overflow-${r.line}`,
            severity: 'warning',
            category: 'Layout Overflow',
            line: r.line,
            title: isEn
              ? `${r.selector}: width: 100% + padding/border overflows`
              : `${r.selector}: width: 100% + padding/border se overflow hoga`,
            message: isEn
              ? `By default (box-sizing: content-box), width: 100% plus horizontal padding/border exceeds 100% width and overflows horizontally.`
              : `Default content-box mein ${r.selector} par width: 100% ke saath horizontal padding/border add hokar total width 100% se zyada ho jati hai (horizontal scroll / clip).`,
            fix: isEn
              ? `Add box-sizing: border-box; to ${r.selector} (or global * { box-sizing: border-box; }), or omit width: 100% on block elements.`
              : `${r.selector} mein box-sizing: border-box; add karo (ya * { box-sizing: border-box; }), ya block element par width: 100% hata do.`
          });
        }
      } else if (extractPercentWidth(r.decls) !== null && (hasHPad || hasHBorder)) {
        hasPaddedSizedBox = true;
      }

      const pxMatch = widthVal.match(/^(\d+(?:\.\d+)?)px$/);
      if (pxMatch && parseFloat(pxMatch[1]) > 360 && !r.decls['max-width']) {
        findings.push({
          id: `css-fixed-width-${r.line}`,
          severity: 'suggestion',
          category: 'Responsive Layout',
          line: r.line,
          title: isEn ? `${r.selector}: fixed width ${widthVal}` : `${r.selector}: fixed width ${widthVal} mobile par cut sakta hai`,
          message: isEn
            ? `Fixed width ${widthVal} without max-width: 100% can overflow narrow mobile screens (360px–375px).`
            : `Fixed width ${widthVal} bina max-width: 100% ke chhoti mobile screen par horizontal overflow bana sakta hai.`,
          fix: 'max-width: 100%; aur box-sizing: border-box; add karo.'
        });
      }
    }

    // Check DOM containers for multi-column % width sum + gap / padding overflow
    function computeNodeDecls(node) {
      const merged = {};
      for (const r of rules) {
        if (selectorMatchesElement(r.selector, node)) {
          Object.assign(merged, r.decls);
        }
      }
      Object.assign(merged, node.inlineDecls || {});
      return merged;
    }

    let domPercentOverflowCaught = false;

    function walkDom(node) {
      if (node.tag !== '#root' && node.children.length >= 2) {
        const parentDecls = computeNodeDecls(node);
        const display = String(parentDecls.display || '').trim().toLowerCase();
        const isFlexOrGrid = display === 'flex' || display === 'inline-flex' || display === 'grid';
        const flexWrap = String(parentDecls['flex-wrap'] || '').trim().toLowerCase();
        const parentHasGap = hasNonZeroGap(parentDecls);
        const parentHasHPad = hasNonZeroHorizontalPadding(parentDecls) || hasNonZeroHorizontalBorder(parentDecls);

        const childWidths = [];
        let childHasHSpacing = false;
        let childHasFlexShrinkSafe = false;

        for (const ch of node.children) {
          const chDecls = computeNodeDecls(ch);
          const pct = extractPercentWidth(chDecls);
          if (pct !== null) {
            childWidths.push(pct);
          }
          if ((hasNonZeroHorizontalPadding(chDecls) || hasNonZeroHorizontalBorder(chDecls)) &&
              String(chDecls['box-sizing'] || '').toLowerCase() !== 'border-box' &&
              !hasGlobalBorderBox) {
            childHasHSpacing = true;
          }
          if (String(chDecls.flex || '').trim() === '1') {
            childHasFlexShrinkSafe = true;
          }
        }

        const sumPct = childWidths.reduce((a, b) => a + b, 0);
        const label = node.classes.length ? `.${node.classes[0]}` : (node.attrs.id ? `#${node.attrs.id}` : `<${node.tag}>`);

        if (childWidths.length >= 2 && sumPct >= 99.5) {
          const hasOverflowCause =
            (isFlexOrGrid && (parentHasGap || parentHasHPad || childHasHSpacing)) ||
            (!isFlexOrGrid && (childHasHSpacing || display === 'inline-block')) ||
            (sumPct > 100);

          if (hasOverflowCause && flexWrap !== 'wrap' && !childHasFlexShrinkSafe) {
            domPercentOverflowCaught = true;
            const widthExpr = childWidths.map((w) => `${w}%`).join(' + ');
            findings.push({
              id: `row-percent-overflow-${node.line}-${label}`,
              severity: 'warning',
              category: 'Layout Overflow',
              line: node.line,
              title: isEn
                ? `${label}: ${widthExpr} with gap/padding can overflow`
                : `${label}: ${widthExpr} + gap/padding se horizontal overflow ho sakta hai`,
              message: isEn
                ? `Children inside ${label} total ${sumPct}% (${widthExpr}). Combined with container gap or padding/border, total width can exceed 100% and overflow horizontally.`
                : `${label} ke children ki widths milkar ${sumPct}% (${widthExpr}) ho rahi hain. Gap ya padding/border judne par total width 100% se badhkar horizontal overflow ya clipping kar sakti hai.`,
              fix: isEn
                ? `Use flex: 1 / flex ratios instead of exact % widths when gap is set, or subtract the gap with calc(), add box-sizing: border-box, and consider flex-wrap: wrap.`
                : `Gap ke saath fixed % ki jagah flex: 3 / flex: 7 ya flex: 1 use karo (ya calc() se gap minus karo), box-sizing: border-box lagao aur chhoti screen ke liye flex-wrap: wrap add karo.`
            });
          }
        }
      }

      for (const child of node.children) {
        walkDom(child);
      }
    }

    walkDom(root);

    // Fallback check if DOM didn't match CSS rules (e.g. CSS-only snippet or selector mismatch)
    if (!domPercentOverflowCaught) {
      const gapContainers = rules.filter((r) => {
        const d = String(r.decls.display || '').toLowerCase();
        const wrap = String(r.decls['flex-wrap'] || '').toLowerCase();
        return (d === 'flex' || d === 'inline-flex' || d === 'grid') &&
          wrap !== 'wrap' &&
          (hasNonZeroGap(r.decls) || hasNonZeroHorizontalPadding(r.decls));
      });
      const pctRules = rules
        .map((r) => ({ rule: r, pct: extractPercentWidth(r.decls) }))
        .filter((item) => item.pct !== null && item.pct > 0 && item.pct < 100);

      if (gapContainers.length > 0 && pctRules.length >= 2) {
        let matchedPair = null;
        for (let i = 0; i < pctRules.length && !matchedPair; i++) {
          for (let j = i + 1; j < pctRules.length; j++) {
            if (pctRules[i].pct + pctRules[j].pct >= 99.5) {
              matchedPair = [pctRules[i], pctRules[j]];
              break;
            }
          }
        }
        if (matchedPair) {
          const c = gapContainers[0];
          const sum = matchedPair[0].pct + matchedPair[1].pct;
          findings.push({
            id: `css-percent-gap-overflow-${c.line}`,
            severity: 'warning',
            category: 'Layout Overflow',
            line: c.line,
            title: isEn
              ? `${c.selector}: ${matchedPair[0].pct}% + ${matchedPair[1].pct}% with gap/padding can overflow`
              : `${c.selector}: ${matchedPair[0].pct}% + ${matchedPair[1].pct}% aur gap/padding se overflow ho sakta hai`,
            message: isEn
              ? `${c.selector} uses gap/padding alongside ${matchedPair[0].pct}% + ${matchedPair[1].pct}% (${sum}%) column widths, which can overflow 100%.`
              : `${c.selector} mein gap/padding ke saath ${matchedPair[0].pct}% + ${matchedPair[1].pct}% (${sum}%) widths hain — milkar 100% se zyada overflow bana sakti hain.`,
            fix: 'Gap ke saath fixed % ki jagah flex ratios (flex: 3 / flex: 7) ya calc() widths use karo aur box-sizing: border-box lagao.'
          });
        }
      }
    }

    if (!hasGlobalBorderBox && hasPaddedSizedBox && !flaggedBoxOverflow) {
      findings.push({
        id: 'suggest-global-border-box',
        severity: 'suggestion',
        category: 'CSS Best Practice',
        line: 1,
        title: isEn ? 'Consider global box-sizing: border-box' : 'Global * { box-sizing: border-box; } add karne ka suggestion',
        message: isEn
          ? 'Your CSS combines explicit widths and padding without a global border-box reset, which easily causes accidental overflow.'
          : 'CSS mein width aur padding saath use hue hain bina global border-box reset ke — isse layout calculations tricky ho jati hain.',
        fix: 'CSS ke top par `*, *::before, *::after { box-sizing: border-box; }` add karo.'
      });
    } else if (!hasGlobalBorderBox && cssBlocks.length > 0 && rules.length >= 2) {
      findings.push({
        id: 'suggest-global-border-box',
        severity: 'suggestion',
        category: 'CSS Best Practice',
        line: 1,
        title: isEn ? 'Add * { box-sizing: border-box; } reset' : 'Style suggestion: * { box-sizing: border-box; }',
        message: isEn
          ? 'Adding a border-box reset keeps widths predictable whenever you add padding or borders.'
          : 'CSS top par global border-box reset rakhne se padding/border add karne par layout width predictable rehti hai.',
        fix: '*, *::before, *::after { box-sizing: border-box; }'
      });
    }

    return findings;
  }

  function lintHtmlCss(code, tone) {
    const src = String(code || '');
    if (!src.trim()) return [];
    const { findings: htmlFindings, cssBlocks, root } = analyzeHtmlAndDom(src, tone);
    const cssFindings = analyzeCssAndLayout(cssBlocks, root, tone);
    const all = [...htmlFindings, ...cssFindings];

    // Sort warnings before suggestions, then by line number
    const rank = { warning: 0, suggestion: 1 };
    all.sort((a, b) => {
      const ra = rank[a.severity] ?? 2;
      const rb = rank[b.severity] ?? 2;
      if (ra !== rb) return ra - rb;
      return (a.line || 0) - (b.line || 0);
    });
    return all;
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.htmlCssLinter = {
    lint: lintHtmlCss
  };
})(window);
