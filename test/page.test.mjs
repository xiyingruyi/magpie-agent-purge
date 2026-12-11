// 假 DOM + 假 magpie，直接跑真实的 page/app.js。
// 真页面跑在 magpie 沙箱里，这里只验逻辑：初始渲染、选择落盘、agents 解析、
// 导入 / 删除、保存失败回滚，以及未知 options 键不被写没。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const appSrc = readFileSync(join(fileURLToPath(new URL(".", import.meta.url)), "../page/app.js"), "utf8");

class Node {
	constructor(tag = "div") {
		this.tag = tag;
		this.children = [];
		this.dataset = {};
		this.attrs = {};
		this.className = "";
		this.value = "";
		this.title = "";
		this.type = "";
		this.hidden = false;
		this.focused = false;
		this._text = "";
	}
	set textContent(value) {
		this._text = String(value);
		this.children = [];
	}
	get textContent() {
		return this._text;
	}
	append(...kids) {
		this.children.push(...kids);
	}
	setAttribute(key, value) {
		this.attrs[key] = String(value);
	}
	focus() {
		this.focused = true;
	}
}

const IDS = [
	"now-persona",
	"now-mode",
	"clear-persona-btn",
	"mode",
	"agents",
	"disabledAgents",
	"q",
	"list",
	"count",
	"status",
	"file",
	"body",
	"pid",
	"pname",
	"import-save",
	"import-reset",
	"import-count",
	"import-err",
	"model-routing",
	"model-rules-count",
	"model-override-warn",
	"resume-model-routing",
	"model-agents-list",
	"model-rules-list",
	"test-model-input",
	"test-model-result",
	"new-model-match",
	"new-model-persona",
	"new-model-mode",
	"add-model-rule",
	"model-err",
	"cat-tabs",
];
const nodes = Object.fromEntries(IDS.map((id) => [id, new Node()]));
nodes.status.hidden = true;
nodes["import-err"].hidden = true;
nodes["clear-persona-btn"].hidden = true;
nodes["model-override-warn"].hidden = true;
nodes["model-err"].hidden = true;
nodes["cat-tabs"].hidden = true;
const document = { getElementById: (id) => nodes[id], createElement: (tag) => new Node(tag) };

class Option {
	constructor(text, value) {
		this.text = text;
		this.value = value;
	}
}

const realSetTimeout = globalThis.setTimeout;
let clock = 1_000_000;
const fakeSetTimeout = (fn) => {
	clock += 5000;
	queueMicrotask(fn);
	return 0;
};

const PERSONAS = [
	{ id: "terse", name: "极简", description: "只回答，不解释" },
	{ id: "neutral", name: "中性助手", description: "最小身份" },
];
const PERSONAS_LOCAL = [
	{ id: "terse", name: "极简·本地", description: "本地覆盖同名" },
	{ id: "only-local", name: "仅本地", description: "不进仓库" },
];
const window = { PERSONAS, PERSONAS_LOCAL };

const calls = [];
let store = { persona: "terse", mode: "append", agents: ["claude"], custom: "keep" };
let failNext = false;
const magpie = {
	ready: Promise.resolve(),
	options: {
		async get() {
			return { ...store };
		},
		async set(options) {
			calls.push({ ...options });
			if (failNext) {
				failNext = false;
				throw new Error("boom");
			}
			store = { ...options };
			return { ...store };
		},
	},
};

const tick = () => new Promise((resolve) => realSetTimeout(resolve, 0));
const settle = async () => {
	for (let i = 0; i < 20; i++) await tick();
};
const textOf = (node) => (node._text ?? "") + (node.children ?? []).map(textOf).join(" ");
const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
const personaButton = (id) => all(nodes.list).find((n) => n.dataset?.persona === id);
const rowOf = (id) => all(nodes.list).find((n) => n.className?.startsWith("persona") && all(n).some((c) => c.dataset?.persona === id));

const ok = (condition, message) => {
	if (!condition) {
		console.error(`✗ ${message}`);
		process.exitCode = 1;
	} else {
		console.log(`✓ ${message}`);
	}
};

runInNewContext(appSrc, {
	magpie,
	window,
	document,
	Option,
	setTimeout: fakeSetTimeout,
	Date: { now: () => clock },
	queueMicrotask,
	Promise,
});
await settle();

ok(nodes["now-persona"].textContent === "极简·本地", "初始状态显示当前人设（本地清单覆盖同名）");
ok(nodes.mode.value === "append", "初始模式来自 options");
ok(nodes.agents.value === "claude", "初始 agents 显示为逗号分隔");
ok(all(nodes.list).filter((n) => n.className === "persona" || n.className === "persona on").length === 3, "仓库清单与本地清单合并，同名不重复");
ok(personaButton("only-local") !== undefined, "本地清单里的新人也列出来");
ok(textOf(nodes.count).includes("全部 3"), "计数显示全部 3");

// 点选另一个人设：落盘、保留 agents 与未知键
personaButton("neutral").onclick();
await settle();
ok(store.persona === "neutral", "点选后 persona 落盘");
ok(JSON.stringify(store.agents) === '["claude"]', "agents 未被写没");
ok(store.custom === "keep", "未知 options 键被保留");
ok(textOf(nodes["now-persona"]) === "中性助手", "当前人设立刻更新");

// agents 输入解析
nodes.agents.value = "claude, codex";
nodes.agents.onchange({ target: { value: "claude, codex" } });
await settle();
ok(JSON.stringify(store.agents) === '["claude","codex"]', "agents 输入按逗号解析");

// disabledAgents 输入解析
nodes.disabledAgents.value = "codex trae";
nodes.disabledAgents.onchange({ target: { value: "codex trae" } });
await settle();
ok(JSON.stringify(store.disabledAgents) === '["codex","trae"]', "disabledAgents 输入按空白解析");
ok(JSON.stringify(store.agents) === '["claude","codex"]', "写入 disabledAgents 时 agents 不被写没");
ok(nodes.disabledAgents.value === "codex, trae", "disabledAgents 回显为逗号分隔");

// 导入 md
nodes.body.value = "---\nname: Mine\n---\nSay only OK.";
nodes.pid.value = "mine";
nodes.pname.value = "";
nodes["import-save"].onclick();
await settle();
ok(store.inlinePersonas?.length === 1 && store.inlinePersonas[0].id === "mine", "导入的人设写入 inlinePersonas");
ok(store.inlinePersonas[0].text.includes("Say only OK."), "导入正文完整保存");
ok(store.persona === "mine", "导入即选中");
ok(textOf(nodes["import-count"]).includes("已导入 1"), "导入计数更新");

// 删除导入
const row = rowOf("mine");
const del = all(row).find((n) => n.className === "del");
del.onclick();
await settle();
ok((store.inlinePersonas ?? []).length === 0, "删除后 inlinePersonas 清空");
ok(store.persona === "", "删除选中的人设后回到跟随");

// 保存失败回滚
failNext = true;
personaButton("terse").onclick();
await settle();
ok(textOf(nodes.status).includes("保存失败"), "保存失败时状态报错");
ok(nodes.status.dataset.state === "error", "状态标记为 error");

// 按模型指定人设：恢复跟随按钮、添加/校验/调序/删除规则、modelPersonasAgents 勾选
personaButton("terse").onclick();
await settle();
ok(nodes["clear-persona-btn"].hidden === false && nodes["model-override-warn"].hidden === true, "无规则时仅显示顶部恢复跟随按钮，不显示分流覆盖横幅");
ok(nodes["new-model-persona"].children[0]?.value === "__off__", "人设下拉首项为 __off__");

const beforeInvalidModel = calls.length;
nodes["new-model-match"].value = "[bad(";
nodes["add-model-rule"].onclick();
ok(nodes["model-err"].hidden === false && calls.length === beforeInvalidModel, "非法正则被拦截且不调用 options.set");

nodes["new-model-match"].value = "claude";
nodes["new-model-persona"].value = "terse";
nodes["new-model-mode"].value = "append";
nodes["new-model-match"].onkeydown({ key: "Enter", preventDefault() {} });
await settle();
nodes["new-model-match"].value = "gpt-4o";
nodes["new-model-persona"].value = "__off__";
nodes["new-model-mode"].value = "";
nodes["add-model-rule"].onclick();
await settle();
const addedRulesCall = calls.at(-1);
ok(
	addedRulesCall.modelPersonas.length === 2 &&
		addedRulesCall.modelPersonas[0].mode === "append" &&
		addedRulesCall.modelPersonas[1].persona === "__off__",
	"支持回车与点击添加模型规则（含独立 mode 与 __off__）",
);
ok(nodes["model-rules-count"].textContent === "2 条规则", "规则计数正确更新");
ok(nodes["model-override-warn"].hidden === false, "有规则且手动选中人设时显示分流覆盖横幅");

// 试测模型名实时高亮，且不重建规则 DOM
const ruleRow0Ref = nodes["model-rules-list"].children[0];
nodes["test-model-input"].value = "claude-sonnet-4";
nodes["test-model-input"].oninput();
ok(nodes["model-rules-list"].children[0] === ruleRow0Ref, "试测模型名时不重建规则 DOM");
ok(nodes["model-rules-list"].children[0].className.includes("matched"), "试测模型名高亮命中规则行");
ok(
	nodes["test-model-result"].textContent.includes("命中第 1 条") && nodes["test-model-result"].textContent.includes("覆盖"),
	"试测结果显示命中条数与全局覆盖提示",
);

nodes["test-model-input"].value = "unknown-model";
nodes["test-model-input"].oninput();
ok(
	!nodes["model-rules-list"].children[0].className.includes("matched") && nodes["test-model-result"].textContent.includes("未命中"),
	"未命中时清除高亮并提示兜底",
);

// 搜索 #q 时不应重建模型规则列表 DOM
nodes.q.value = "极简";
nodes.q.oninput();
ok(nodes["model-rules-list"].children[0] === ruleRow0Ref, "搜索人设列表时不重建模型规则 DOM");
nodes.q.value = "";
nodes.q.oninput();

// 分类筛选：无分类且无导入时隐藏，导入带 category 的人设后显示并可过滤
ok(nodes["cat-tabs"].hidden === true, "无分类且无导入人设时隐藏分类栏");
nodes.body.value = "---\nname: 分类人设\ncategory: 写作\n---\nHello";
nodes.pid.value = "cat-demo";
nodes["import-save"].onclick();
await settle();
ok(nodes["cat-tabs"].hidden === false && nodes["cat-tabs"].children.length >= 2, "有分类人设时动态显示分类筛选栏");
const catTab = nodes["cat-tabs"].children.find((b) => b.textContent.includes("写作"));
ok(catTab !== undefined, "分类栏自动提取 frontmatter category");
const ruleRow0AfterImport = nodes["model-rules-list"].children[0];
catTab.onclick();
ok(nodes.list.children.length === 1 && textOf(nodes.list.children[0]).includes("分类人设"), "点击分类可过滤人设列表");
ok(nodes["model-rules-list"].children[0] === ruleRow0AfterImport, "切换分类时不重建模型规则 DOM");
nodes["cat-tabs"].children[0].onclick();

// 删除正被模型规则引用的导入人设应被拦截
nodes["new-model-match"].value = "writer";
nodes["new-model-persona"].value = "cat-demo";
nodes["new-model-mode"].value = "";
nodes["add-model-rule"].onclick();
await settle();
const catRow = rowOf("cat-demo");
const catDel = all(catRow).find((n) => n.className === "del");
catDel.onclick();
await settle();
ok(nodes["import-err"].hidden === false && (store.inlinePersonas ?? []).length === 1, "被模型规则引用的导入人设不可直接删除");
// 先删掉引用规则，再删除导入人设
const row2Del = nodes["model-rules-list"].children[2].children[3].children[2];
row2Del.onclick();
await settle();
const catDel2 = all(rowOf("cat-demo")).find((n) => n.className === "del");
catDel2.onclick();
await settle();
ok((store.inlinePersonas ?? []).length === 0, "解除引用后导入人设可正常删除");

// 行内修改单规则模式：append -> strict -> 跟随全局（删除 mode 字段）
const row0ModeSel = nodes["model-rules-list"].children[0].children[2];
row0ModeSel.value = "strict";
row0ModeSel.onchange();
await settle();
ok(calls.at(-1).modelPersonas[0].mode === "strict", "行内可修改单规则模式");
row0ModeSel.value = "";
row0ModeSel.onchange();
await settle();
ok(!("mode" in calls.at(-1).modelPersonas[0]), "切回跟随全局时移除规则 mode 字段");

// 行内编辑非法正则：拦截并回滚
const row0Match = nodes["model-rules-list"].children[0].children[0];
row0Match.value = "[invalid";
row0Match.onchange();
ok(nodes["model-err"].hidden === false && row0Match.value === "claude", "行内修改非法正则时报错并回滚");

// ↓ 下移第一条规则，再 ↑ 上移回来，然后删除第一条规则
const row0DownBtn = nodes["model-rules-list"].children[0].children[3].children[1];
row0DownBtn.onclick();
await settle();
ok(calls.at(-1).modelPersonas[0].match === "gpt-4o", "↓ 按钮可下移规则优先级");

const row1UpBtn = nodes["model-rules-list"].children[1].children[3].children[0];
row1UpBtn.onclick();
await settle();
ok(calls.at(-1).modelPersonas[0].match === "claude", "↑ 按钮可上移规则优先级");

const row0Del = nodes["model-rules-list"].children[0].children[3].children[2];
row0Del.onclick();
await settle();
ok(calls.at(-1).modelPersonas.length === 1 && calls.at(-1).modelPersonas[0].match === "gpt-4o", "删除按钮移除对应规则");

// 保存失败时 modelPersonas 必须回滚到上一次已确认快照
failNext = true;
nodes["new-model-match"].value = "deepseek";
nodes["new-model-persona"].value = "neutral";
nodes["add-model-rule"].onclick();
await settle();
ok(nodes["model-rules-list"].children.length === 1 && nodes["model-rules-count"].textContent === "1 条规则", "保存失败时模型规则回滚到已确认快照");

// 勾选 modelPersonasAgents
const modelClaudeChip = nodes["model-agents-list"].children.find((c) => c.dataset?.agent === "claude");
const modelClaudeCb = modelClaudeChip.children.find((k) => k.type === "checkbox");
modelClaudeCb.checked = true;
modelClaudeCb.onchange();
await settle();
ok(JSON.stringify(calls.at(-1).modelPersonasAgents) === '["claude"]', "勾选 modelPersonasAgents 写入 options");

// 先选一个人设触发覆盖横幅，再点击恢复跟随按钮
personaButton("terse").onclick();
await settle();
ok(nodes["model-override-warn"].hidden === false, "有规则且选中人设时显示覆盖横幅");
nodes["resume-model-routing"].onclick();
await settle();
ok(calls.at(-1).persona === "", "点击恢复跟随将 persona 置空");
ok(nodes["clear-persona-btn"].hidden === true && nodes["model-override-warn"].hidden === true, "恢复跟随后隐藏覆盖提示");

// 校验 app.js 中引用的所有静态 ID 在 index.html 中均存在
const htmlSrc = readFileSync(join(fileURLToPath(new URL(".", import.meta.url)), "../page/index.html"), "utf8");
for (const match of appSrc.matchAll(/\$\("([^"]+)"\)/g)) {
	ok(htmlSrc.includes(`id="${match[1]}"`), `index.html 包含 #${match[1]}`);
}

console.log("page ok");