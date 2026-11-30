import { snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";

/** Common LaTeX commands, environments and packages for VS Code–style completion. */

const ENVIRONMENTS = [
  "document", "abstract", "itemize", "enumerate", "description", "quote", "quotation",
  "verse", "center", "flushleft", "flushright", "figure", "figure*", "table", "table*",
  "tabular", "tabularx", "array", "matrix", "pmatrix", "bmatrix", "vmatrix", "Bmatrix",
  "cases", "align", "align*", "aligned", "alignat", "gather", "gather*", "gathered",
  "equation", "equation*", "eqnarray", "multline", "split", "theorem", "lemma", "proof",
  "definition", "corollary", "proposition", "remark", "example", "verbatim", "lstlisting",
  "minted", "minipage", "frame", "block", "columns", "tikzpicture", "axis", "letter",
  "titlepage", "appendix", "bibliography",
];

const COMMANDS: Completion[] = [
  // structure
  cmd("documentclass", "class", "\\documentclass{${1:article}}"),
  cmd("usepackage", "package", "\\usepackage{${1:package}}"),
  cmd("begin", "env", "\\begin{${1:environment}}\n\t${2}\n\\end{${1:environment}}"),
  cmd("end", "env", "\\end{${1:environment}}"),
  cmd("section", "section", "\\section{${1:title}}"),
  cmd("subsection", "section", "\\subsection{${1:title}}"),
  cmd("subsubsection", "section", "\\subsubsection{${1:title}}"),
  cmd("paragraph", "section", "\\paragraph{${1:title}}"),
  cmd("subparagraph", "section", "\\subparagraph{${1:title}}"),
  cmd("chapter", "section", "\\chapter{${1:title}}"),
  cmd("part", "section", "\\part{${1:title}}"),
  cmd("title", null, "\\title{${1:title}}"),
  cmd("author", null, "\\author{${1:name}}"),
  cmd("date", null, "\\date{${1:\\today}}"),
  cmd("maketitle", null, "\\maketitle"),
  cmd("tableofcontents", null, "\\tableofcontents"),
  cmd("newpage", null, "\\newpage"),
  cmd("clearpage", null, "\\clearpage"),
  cmd("label", null, "\\label{${1:key}}"),
  cmd("ref", null, "\\ref{${1:key}}"),
  cmd("eqref", null, "\\eqref{${1:key}}"),
  cmd("pageref", null, "\\pageref{${1:key}}"),
  cmd("cite", null, "\\cite{${1:key}}"),
  cmd("bibliography", null, "\\bibliography{${1:refs}}"),
  cmd("bibliographystyle", null, "\\bibliographystyle{${1:plain}}"),
  cmd("footnote", null, "\\footnote{${1:text}}"),
  cmd("url", null, "\\url{${1:https://}}"),
  cmd("href", null, "\\href{${1:https://}}{${2:text}}"),
  cmd("input", null, "\\input{${1:file}}"),
  cmd("include", null, "\\include{${1:file}}"),
  cmd("item", null, "\\item ${1}"),

  // text formatting
  cmd("textbf", "bold", "\\textbf{${1:text}}"),
  cmd("textit", "italic", "\\textit{${1:text}}"),
  cmd("emph", "emphasis", "\\emph{${1:text}}"),
  cmd("texttt", "mono", "\\texttt{${1:text}}"),
  cmd("textsf", null, "\\textsf{${1:text}}"),
  cmd("textrm", null, "\\textrm{${1:text}}"),
  cmd("textsc", null, "\\textsc{${1:text}}"),
  cmd("underline", null, "\\underline{${1:text}}"),
  cmd("textcolor", null, "\\textcolor{${1:red}}{${2:text}}"),
  cmd("colorbox", null, "\\colorbox{${1:yellow}}{${2:text}}"),
  cmd("sout", null, "\\sout{${1:text}}"),
  cmd("text", "math→text", "\\text{${1:text}}"),
  cmd("hspace", null, "\\hspace{${1:1em}}"),
  cmd("vspace", null, "\\vspace{${1:1em}}"),
  cmd("smallskip", null, "\\smallskip"),
  cmd("medskip", null, "\\medskip"),
  cmd("bigskip", null, "\\bigskip"),

  // math
  cmd("frac", "fraction", "\\frac{${1:num}}{${2:den}}"),
  cmd("dfrac", "fraction", "\\dfrac{${1:num}}{${2:den}}"),
  cmd("tfrac", "fraction", "\\tfrac{${1:num}}{${2:den}}"),
  cmd("sqrt", null, "\\sqrt{${1:x}}"),
  cmd("sum", null, "\\sum_{${1:i=1}}^{${2:n}}"),
  cmd("prod", null, "\\prod_{${1:i=1}}^{${2:n}}"),
  cmd("int", null, "\\int_{${1:a}}^{${2:b}}"),
  cmd("iint", null, "\\iint"),
  cmd("oint", null, "\\oint"),
  cmd("lim", null, "\\lim_{${1:x \\to 0}}"),
  cmd("infty", null, "\\infty"),
  cmd("partial", null, "\\partial"),
  cmd("nabla", null, "\\nabla"),
  cmd("cdot", null, "\\cdot"),
  cmd("times", null, "\\times"),
  cmd("div", null, "\\div"),
  cmd("pm", null, "\\pm"),
  cmd("mp", null, "\\mp"),
  cmd("leq", null, "\\leq"),
  cmd("geq", null, "\\geq"),
  cmd("neq", null, "\\neq"),
  cmd("approx", null, "\\approx"),
  cmd("equiv", null, "\\equiv"),
  cmd("sim", null, "\\sim"),
  cmd("propto", null, "\\propto"),
  cmd("in", null, "\\in"),
  cmd("notin", null, "\\notin"),
  cmd("subset", null, "\\subset"),
  cmd("supset", null, "\\supset"),
  cmd("subseteq", null, "\\subseteq"),
  cmd("cup", null, "\\cup"),
  cmd("cap", null, "\\cap"),
  cmd("emptyset", null, "\\emptyset"),
  cmd("forall", null, "\\forall"),
  cmd("exists", null, "\\exists"),
  cmd("nexists", null, "\\nexists"),
  cmd("Rightarrow", null, "\\Rightarrow"),
  cmd("Leftarrow", null, "\\Leftarrow"),
  cmd("Leftrightarrow", null, "\\Leftrightarrow"),
  cmd("rightarrow", null, "\\rightarrow"),
  cmd("leftarrow", null, "\\leftarrow"),
  cmd("to", null, "\\to"),
  cmd("mapsto", null, "\\mapsto"),
  cmd("ldots", null, "\\ldots"),
  cmd("cdots", null, "\\cdots"),
  cmd("vdots", null, "\\vdots"),
  cmd("ddots", null, "\\ddots"),
  cmd("overline", null, "\\overline{${1:x}}"),
  cmd("underline", null, "\\underline{${1:x}}"),
  cmd("hat", null, "\\hat{${1:x}}"),
  cmd("bar", null, "\\bar{${1:x}}"),
  cmd("vec", null, "\\vec{${1:x}}"),
  cmd("dot", null, "\\dot{${1:x}}"),
  cmd("ddot", null, "\\ddot{${1:x}}"),
  cmd("tilde", null, "\\tilde{${1:x}}"),
  cmd("mathbb", null, "\\mathbb{${1:R}}"),
  cmd("mathcal", null, "\\mathcal{${1:X}}"),
  cmd("mathbf", null, "\\mathbf{${1:x}}"),
  cmd("mathrm", null, "\\mathrm{${1:x}}"),
  cmd("mathit", null, "\\mathit{${1:x}}"),
  cmd("mathfrak", null, "\\mathfrak{${1:g}}"),
  cmd("left", null, "\\left${1:(}"),
  cmd("right", null, "\\right${1:)}"),

  // Greek
  ...greek(),
];

function cmd(name: string, detail: string | null, snippet: string): Completion {
  return snippetCompletion(snippet, {
    label: "\\" + name,
    type: "keyword",
    detail: detail ?? undefined,
    boost: name.length <= 4 ? 1 : 0,
  });
}

function greek(): Completion[] {
  const names = [
    "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta", "theta",
    "vartheta", "iota", "kappa", "lambda", "mu", "nu", "xi", "pi", "varpi", "rho", "varrho",
    "sigma", "varsigma", "tau", "upsilon", "phi", "varphi", "chi", "psi", "omega",
    "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon", "Phi", "Psi", "Omega",
  ];
  return names.map((n) => snippetCompletion("\\" + n, { label: "\\" + n, type: "constant", detail: "greek" }));
}

const ENV_COMPLETIONS: Completion[] = ENVIRONMENTS.map((env) =>
  snippetCompletion(`\\begin{${env}}\n\t\${1}\n\\end{${env}}`, {
    label: `env:${env}`,
    type: "class",
    detail: `\\begin{${env}}…\\end{${env}}`,
    apply: `\\begin{${env}}\n\t\${1}\n\\end{${env}}`,
  })
);

const ALL: Completion[] = [...COMMANDS, ...ENV_COMPLETIONS];

/** CodeMirror completion source for LaTeX. */
export function latexCompletionSource(context: CompletionContext): CompletionResult | null {
  // After \begin{ or \end{ suggest environment names.
  const envMatch = context.matchBefore(/\\(begin|end)\{[A-Za-z*]*$/);
  if (envMatch) {
    const brace = envMatch.text.lastIndexOf("{");
    const from = envMatch.from + brace + 1;
    const insideEnd = envMatch.text.startsWith("\\end");
    const options: Completion[] = ENVIRONMENTS.map((env) => ({
      label: env,
      type: "class",
      apply: env,
    }));
    if (insideEnd) {
      // Suggest the most recently opened environment first.
      const doc = context.state.doc.toString().slice(0, context.pos);
      const open = findOpenEnvironment(doc);
      if (open) options.unshift({ label: open, type: "class", apply: open, boost: 99 });
    }
    return { from, options, validFor: /^[A-Za-z*]*$/ };
  }

  // \usepackage{...} minimal package suggestions.
  const pkgMatch = context.matchBefore(/\\usepackage(\[[^\]]*\])?\{[A-Za-z0-9,.-]*$/);
  if (pkgMatch) {
    const brace = pkgMatch.text.lastIndexOf("{");
    const from = pkgMatch.from + brace + 1;
    return { from, options: PACKAGES.map((p) => ({ label: p, type: "namespace" })), validFor: /^[A-Za-z0-9,.-]*$/ };
  }

  // Backslash command.
  const word = context.matchBefore(/\\[A-Za-z]*$/);
  if (word) {
    if (word.from === word.to && !context.explicit) return null;
    return { from: word.from, options: ALL, validFor: /^\\?[A-Za-z]*$/ };
  }

  if (context.explicit) {
    return { from: context.pos, options: ALL };
  }
  return null;
}

function findOpenEnvironment(doc: string): string | null {
  const stack: string[] = [];
  const re = /\\(begin|end)\{([A-Za-z*]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(doc))) {
    if (m[1] === "begin") stack.push(m[2]);
    else {
      const idx = stack.lastIndexOf(m[2]);
      if (idx >= 0) stack.splice(idx, 1);
    }
  }
  return stack.length ? stack[stack.length - 1] : null;
}

const PACKAGES = [
  "amsmath", "amssymb", "amsfonts", "amsthm", "mathtools", "geometry", "graphicx", "xcolor",
  "hyperref", "booktabs", "array", "multirow", "multicol", "longtable", "tabularx", "float",
  "caption", "subcaption", "subfig", "enumitem", "listings", "minted", "verbatim", "fancyhdr",
  "titlesec", "titling", "setspace", "parskip", "indentfirst", "babel", "inputenc", "fontenc",
  "fontspec", "polyglossia", "csquotes", "natbib", "biblatex", "cite", "url", "tikz", "pgfplots",
  "pgf", "standalone", "beamer", "memoir", "article", "book", "report", "letter", "algorithm2e",
  "algorithmicx", "algpseudocode", "cleveref", "siunitx", "physics", "braket", "cancel", "xfrac",
  "nicefrac", "microtype", "ragged2e", "lipsum", "blindtext", "appendix", "tocbibind", "imakeidx",
];
