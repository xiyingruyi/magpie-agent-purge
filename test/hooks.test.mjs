import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const { onRequest, purgeHome, resolvePersona, stripIdentity, stripFrontmatter } = await import("../hooks.js");

const PERSONA = "Your name is Canary-9f3a. Be terse.";
const OTHER = "Your name is Otter-1c7e. Answer in one line.";
const HOST = "You are Claude, made by Anthropic.\nUse the Read tool before editing.";
const STRIPPED = "Use the Read tool before editing.";

let home;

function makeHome(state = { persona: "canary", default: { mode: "strict" } }) {
	const dir = mkdtempSync(join(tmpdir(), "magpie-agent-purge-"));
	mkdirSync(join(dir, "personas"), { recursive: true });
	writeFileSync(join(dir, "personas", "canary.md"), ["---", "name: Canary", "---", PERSONA].join("\n"));
	writeFileSync(join(dir, "state.json"), JSON.stringify({ v: 1, ...state }));
	process.env.AGENT_PURGE_HOME = dir;
	return dir;
}

const ctx = (protocol, options = {}, agent = "claude") => ({ protocol, agent, options, report: () => {} });

const bodies = {
	anthropic: () => ({ system: HOST, messages: [{ role: "user", content: "hi" }] }),
	chat: () => ({ messages: [{ role: "system", content: HOST }, { role: "user", content: "hi" }] }),
	responses: () => ({ instructions: HOST, input: [{ role: "user", content: "hi" }] }),
	gemini: () => ({ systemInstruction: { parts: [{ text: HOST }] }, contents: [{ role: "user", parts: [{ text: "hi" }] }] }),
};

const systemOf = {
	anthropic: (b) => (Array.isArray(b.system) ? b.system.map((x) => x.text).join("\n\n") : b.system),
	chat: (b) => b.messages.find((m) => m.role === "system").content,
	responses: (b) => b.instructions,
	gemini: (b) => b.systemInstruction.parts.map((x) => x.text).join("\n\n"),
};

beforeEach(() => {
	home = makeHome();
});

after(() => {
	delete process.env.AGENT_PURGE_HOME;
});

describe("protocol × mode", () => {
	for (const protocol of Object.keys(bodies)) {
		it(`${protocol}: off 原样放行`, async () => {
			const body = bodies[protocol]();
			const before = JSON.stringify(body);
			assert.equal(await onRequest(body, ctx(protocol, { mode: "off" })), undefined);
			assert.equal(JSON.stringify(body), before);
		});

		it(`${protocol}: strict 只留人设`, async () => {
			const body = bodies[protocol]();
			await onRequest(body, ctx(protocol, { mode: "strict" }));
			assert.equal(systemOf[protocol](body), PERSONA);
		});

		it(`${protocol}: append 人设在最前，宿主原样`, async () => {
			const body = bodies[protocol]();
			await onRequest(body, ctx(protocol, { mode: "append" }));
			assert.equal(systemOf[protocol](body), `${PERSONA}\n\n${HOST}`);
		});

		it(`${protocol}: replace 去掉身份句`, async () => {
			const body = bodies[protocol]();
			await onRequest(body, ctx(protocol, { mode: "replace" }));
			assert.equal(systemOf[protocol](body), `${PERSONA}\n\n${STRIPPED}`);
		});

		it(`${protocol}: 默认模式来自 state.json`, async () => {
			const body = bodies[protocol]();
			await onRequest(body, ctx(protocol));
			assert.equal(systemOf[protocol](body), PERSONA);
		});

		it(`${protocol}: agents 白名单之外放行`, async () => {
			const body = bodies[protocol]();
			const before = JSON.stringify(body);
			assert.equal(await onRequest(body, ctx(protocol, { agents: ["codex"] }, "claude")), undefined);
			assert.equal(JSON.stringify(body), before);
		});

		it(`${protocol}: disabledAgents 排除的 agent 放行`, async () => {
			const body = bodies[protocol]();
			const before = JSON.stringify(body);
			assert.equal(await onRequest(body, ctx(protocol, { disabledAgents: ["claude"] }, "claude")), undefined);
			assert.equal(JSON.stringify(body), before);
		});

		it(`${protocol}: 同时命中 agents 与 disabledAgents 时按排除`, async () => {
			const body = bodies[protocol]();
			const before = JSON.stringify(body);
			const options = { agents: ["claude"], disabledAgents: ["claude"] };
			assert.equal(await onRequest(body, ctx(protocol, options, "claude")), undefined);
			assert.equal(JSON.stringify(body), before);
		});

		it(`${protocol}: 不在 disabledAgents 里的 agent 照常改写`, async () => {
			const body = bodies[protocol]();
			await onRequest(body, ctx(protocol, { mode: "append", disabledAgents: ["codex"] }, "claude"));
			assert.equal(systemOf[protocol](body), `${PERSONA}\n\n${HOST}`);
		});
	}
});

describe("人设来源", () => {
	it("页面导入的人设优先于同名磁盘文件", async () => {
		writeFileSync(join(home, "personas", "dup.md"), "FROM-DISK");
		const body = bodies.anthropic();
		await onRequest(
			body,
			ctx("anthropic", { mode: "strict", persona: "dup", inlinePersonas: [{ id: "dup", text: "FROM-PAGE" }] }),
		);
		assert.equal(systemOf.anthropic(body), "FROM-PAGE");
	});

	it("导入人设的 frontmatter 会被剥掉", async () => {
		const body = bodies.anthropic();
		await onRequest(
			body,
			ctx("anthropic", {
				mode: "strict",
				persona: "mine",
				inlinePersonas: [{ id: "mine", text: "---\nname: Ignored\n---\nSay only OK." }],
			}),
		);
		assert.equal(systemOf.anthropic(body), "Say only OK.");
	});

	it("options.persona 覆盖 state.persona", async () => {
		writeFileSync(join(home, "personas", "other.md"), "OTHER");
		const body = bodies.anthropic();
		await onRequest(body, ctx("anthropic", { mode: "strict", persona: "other" }));
		assert.equal(systemOf.anthropic(body), "OTHER");
	});

	it("人设文件不存在时放行", async () => {
		const body = bodies.anthropic();
		assert.equal(await onRequest(body, ctx("anthropic", { mode: "strict", persona: "missing" })), undefined);
		assert.equal(body.system, HOST);
	});
});

describe("健壮性", () => {
	it("未知协议放行", async () => {
		const body = { system: "x" };
		assert.equal(await onRequest(body, ctx("cohere", { mode: "strict" })), undefined);
		assert.equal(body.system, "x");
	});

	it("坏 body 不抛异常", async () => {
		assert.equal(await onRequest(null, ctx("anthropic")), undefined);
		assert.equal(await onRequest("junk", ctx("anthropic")), undefined);
		assert.equal(await onRequest([], ctx("anthropic")), undefined);
	});

	it("坏 inlinePersonas 被忽略", async () => {
		for (const inlinePersonas of ["junk", [{ id: 42 }], [{ id: "blank", text: "   " }]]) {
			const body = bodies.anthropic();
			assert.equal(
				await onRequest(body, ctx("anthropic", { mode: "strict", persona: "blank", inlinePersonas })),
				undefined,
			);
			assert.equal(body.system, HOST);
		}
	});

	it("路径穿越 id 不会被拼成文件路径", async () => {
		const body = bodies.anthropic();
		assert.equal(await onRequest(body, ctx("anthropic", { mode: "strict", persona: "../../etc/passwd" })), undefined);
		assert.equal(body.system, HOST);
	});

	it("坏 state.json 按 off 处理", async () => {
		writeFileSync(join(home, "state.json"), "{not json");
		const body = bodies.anthropic();
		assert.equal(await onRequest(body, ctx("anthropic")), undefined);
		assert.equal(body.system, HOST);
	});

	it("anthropic 的 cache_control 块在 append 时保留", async () => {
		const block = { type: "text", text: HOST, cache_control: { type: "ephemeral" } };
		const body = { system: [block] };
		await onRequest(body, ctx("anthropic", { mode: "append" }));
		assert.deepEqual(body.system[1], { type: "text", text: HOST, cache_control: { type: "ephemeral" } });
	});

	it("report 抛错不影响放行", async () => {
		const body = bodies.anthropic();
		const bad = { protocol: "anthropic", options: { mode: "strict" }, report: () => { throw new Error("boom"); } };
		assert.equal(await onRequest(body, bad), body);
	});
});

describe("辅助函数", () => {
	it("stripFrontmatter 只剥开头的块", () => {
		assert.equal(stripFrontmatter("---\na: b\n---\nbody"), "body");
		assert.equal(stripFrontmatter("body\n---\na: b\n---"), "body\n---\na: b\n---");
	});

	it("stripIdentity 只删自称 + 点名的行", () => {
		assert.equal(stripIdentity("You are Claude.\nUse tools."), "Use tools.");
		assert.equal(stripIdentity("You are helpful.\nUse tools."), "You are helpful.\nUse tools.");
	});

	it("purgeHome 支持相对路径与默认值", () => {
		assert.match(purgeHome(""), /\.agent-purge$/);
		assert.equal(purgeHome("/tmp/x"), "/tmp/x");
	});
});
describe("state.json 的停用与分家", () => {
	// 宿主原样 = 这次请求没被人设改写
	it("总暂停优先于 options.mode", async () => {
		home = makeHome({ persona: "canary", default: { mode: "off" }, overrides: { claude: { mode: "append" } } });
		const body = bodies.anthropic();
		assert.equal(await onRequest(body, ctx("anthropic", { mode: "append" })), undefined);
		assert.equal(systemOf.anthropic(body), HOST);
		assert.equal(resolvePersona({ mode: "append" }, home, "claude").blockedBy, "global-pause");
	});

	it("这家自己 off 只放行这一家", async () => {
		home = makeHome({ persona: "canary", default: { mode: "append" }, overrides: { claude: { mode: "off" } } });
		const mine = bodies.anthropic();
		assert.equal(await onRequest(mine, ctx("anthropic")), undefined);
		assert.equal(systemOf.anthropic(mine), HOST);
		assert.equal(resolvePersona({}, home, "claude").blockedBy, "harness-off");

		const other = bodies.anthropic();
		await onRequest(other, ctx("anthropic", {}, "codex"));
		assert.equal(systemOf.anthropic(other), `${PERSONA}\n\n${HOST}`);
	});

	it("disabledHarnesses 停用名单只放行名单里的", async () => {
		home = makeHome({ persona: "canary", default: { mode: "append" }, disabledHarnesses: ["claude"] });
		const mine = bodies.anthropic();
		assert.equal(await onRequest(mine, ctx("anthropic")), undefined);
		assert.equal(systemOf.anthropic(mine), HOST);
		assert.equal(resolvePersona({}, home, "claude").blockedBy, "harness-disabled");

		const other = bodies.anthropic();
		await onRequest(other, ctx("anthropic", {}, "codex"));
		assert.equal(systemOf.anthropic(other), `${PERSONA}\n\n${HOST}`);
	});

	it("overrides 里可以给单家换人设与模式", async () => {
		home = makeHome({ persona: "canary", default: { mode: "append" }, overrides: { claude: { persona: "other", mode: "strict" } } });
		writeFileSync(join(home, "personas", "other.md"), OTHER);

		const mine = bodies.anthropic();
		await onRequest(mine, ctx("anthropic"));
		assert.equal(systemOf.anthropic(mine), OTHER);

		const other = bodies.anthropic();
		await onRequest(other, ctx("anthropic", {}, "codex"));
		assert.equal(systemOf.anthropic(other), `${PERSONA}\n\n${HOST}`);
	});

	it("options.persona 仍然压过 overrides", async () => {
		home = makeHome({ persona: "canary", default: { mode: "append" }, overrides: { claude: { persona: "other" } } });
		writeFileSync(join(home, "personas", "other.md"), OTHER);
		const body = bodies.anthropic();
		await onRequest(body, ctx("anthropic", { persona: "canary" }));
		assert.equal(systemOf.anthropic(body), `${PERSONA}\n\n${HOST}`);
	});

	it("缺 default.mode 按 replace 兜底", async () => {
		home = makeHome({ persona: "canary" });
		assert.equal(resolvePersona({}, home, "claude").mode, "replace");
		const body = bodies.anthropic();
		await onRequest(body, ctx("anthropic"));
		assert.equal(systemOf.anthropic(body), `${PERSONA}\n\n${STRIPPED}`);
	});
});

describe("插件自带的人设", () => {
	it("磁盘没有该人设时用插件自带的", () => {
		home = makeHome(); // personas/ 里只有 canary.md
		const r = resolvePersona({ persona: "neutral" }, home, "claude");
		assert.equal(r.source, "bundled");
		assert.ok(r.text.length > 0);
		assert.ok(!r.text.startsWith("---"), "frontmatter 不进 prompt");
	});

	it("磁盘上的人设压过自带的", () => {
		home = makeHome();
		writeFileSync(join(home, "personas", "neutral.md"), "Custom neutral body.");
		const r = resolvePersona({ persona: "neutral" }, home, "claude");
		assert.equal(r.source, "disk");
		assert.equal(r.text, "Custom neutral body.");
	});

	it("谁都没有就什么都不注入", () => {
		home = makeHome();
		const r = resolvePersona({ persona: "nobody" }, home, "claude");
		assert.equal(r.source, "none");
		assert.equal(r.text, "");
	});

	it("清单 page/personas.js 的每一项都与 personas/<id>.md 精确匹配且可兜底读取", () => {
		home = makeHome();
		const root = fileURLToPath(new URL("..", import.meta.url));
		const sandbox = { window: {} };
		runInNewContext(readFileSync(join(root, "page", "personas.js"), "utf8"), sandbox);
		const catalog = sandbox.window.PERSONAS;
		const files = new Set(readdirSync(join(root, "personas")).filter((f) => f.endsWith(".md")));
		assert.ok(Array.isArray(catalog) && catalog.length > 0);
		assert.equal(catalog.length, files.size, "清单条目数与 personas/*.md 文件数一致");
		for (const item of catalog) {
			assert.ok(files.has(`${item.id}.md`), `文件名大小写必须与 id 一致: ${item.id}.md`);
			const r = resolvePersona({ persona: item.id }, home, "claude");
			assert.equal(r.source, "bundled", `${item.id} 应命中 bundled`);
			assert.ok(r.text.length > 0, `${item.id} 正文不能为空`);
			assert.ok(!r.text.startsWith("---"), `${item.id} frontmatter 不应进 prompt`);
		}
	});
});

describe("按模型自动路由与缓存", () => {
	const modelRules = [
		{ match: "[invalid(", persona: "beta" }, // 非法正则应被安全忽略
		{ match: "claude", persona: "beta" },
		{ match: "gpt-4o", persona: "__off__" },
		{ match: "deepseek", persona: "alpha" },
	];

	beforeEach(() => {
		home = makeHome({
			persona: "canary",
			default: { harness: "codex", mode: "strict" },
			overrides: { claude: { persona: "alpha", mode: "strict" } },
		});
		writeFileSync(join(home, "personas", "alpha.md"), "---\nname: Alpha\n---\nPERSONA_ALPHA");
		writeFileSync(join(home, "personas", "beta.md"), "---\nname: Beta\n---\nPERSONA_BETA");
	});

	it("按模型正则大小写不敏感匹配，并覆盖 state.overrides", async () => {
		const body = { ...bodies.anthropic(), model: "Claude-3-5-Sonnet" };
		await onRequest(body, ctx("anthropic", { mode: "strict", modelPersonas: modelRules }, "claude"));
		assert.equal(systemOf.anthropic(body), "PERSONA_BETA");
	});

	it("支持 ctx.model 回退，且交替读取多个磁盘人设不串台", async () => {
		const body = bodies.chat();
		await onRequest(body, {
			protocol: "chat",
			agent: "codex",
			model: "deepseek-chat",
			options: { mode: "strict", modelPersonas: modelRules },
			report: () => {},
		});
		assert.equal(systemOf.chat(body), "PERSONA_ALPHA");
	});

	it("__off__ 跳过注入并上报 skipped", async () => {
		const body = { ...bodies.anthropic(), model: "gpt-4o-mini" };
		const reports = [];
		const result = await onRequest(body, {
			protocol: "anthropic",
			agent: "claude",
			options: { mode: "strict", modelPersonas: modelRules },
			report: (state, bytes) => reports.push([state, bytes]),
		});
		assert.equal(result, undefined);
		assert.deepEqual(reports, [["skipped", 0]]);
		assert.equal(body.system, HOST);
	});

	it("options.persona 显式指定优先于 modelPersonas（含 __off__）", async () => {
		const body = { ...bodies.anthropic(), model: "gpt-4o" };
		await onRequest(body, ctx("anthropic", { mode: "strict", persona: "canary", modelPersonas: modelRules }, "claude"));
		assert.equal(systemOf.anthropic(body), PERSONA);
	});

	it("modelPersonasAgents 限定仅对指定 agent 生效", async () => {
		const body = { ...bodies.anthropic(), model: "claude-3-5-sonnet" };
		await onRequest(
			body,
			ctx(
				"anthropic",
				{ mode: "strict", modelPersonas: [{ match: "claude", persona: "beta" }], modelPersonasAgents: ["codex"] },
				"claude",
			),
		);
		assert.equal(systemOf.anthropic(body), "PERSONA_ALPHA");
	});

	it("非字符串 body.model 回退到 ctx.model 且空 match 被忽略", async () => {
		const body = bodies.anthropic();
		body.model = { id: "gpt-4o" };
		await onRequest(body, {
			protocol: "anthropic",
			agent: "claude",
			model: "claude-3-5-sonnet",
			options: {
				mode: "strict",
				modelPersonas: [
					{ match: "   ", persona: "__off__" },
					{ match: "claude", persona: "beta" },
				],
			},
			report: () => {},
		});
		assert.equal(systemOf.anthropic(body), "PERSONA_BETA");
	});

	it("多文件 LRU 缓存超过 32 个文件后仍正常读取", async () => {
		for (let i = 0; i < 34; i++) {
			const pid = `lru-${i}`;
			writeFileSync(join(home, "personas", `${pid}.md`), `PERSONA_${i}`);
			const req = { ...bodies.anthropic(), model: `model-${i}` };
			await onRequest(
				req,
				ctx("anthropic", { mode: "strict", modelPersonas: [{ match: `^model-${i}$`, persona: pid }] }, "claude"),
			);
			assert.equal(systemOf.anthropic(req), `PERSONA_${i}`);
		}
	});

	it("规则独立 mode 覆盖非 off 全局 mode；全局 off 与 state 停用仍最优先", async () => {
		const rAppend = { ...bodies.anthropic(), model: "claude-3-5-sonnet" };
		await onRequest(
			rAppend,
			ctx("anthropic", { mode: "strict", modelPersonas: [{ match: "claude", persona: "beta", mode: "append" }] }, "claude"),
		);
		assert.equal(systemOf.anthropic(rAppend), `PERSONA_BETA\n\n${HOST}`);

		const rGlobalOff = { ...bodies.anthropic(), model: "claude-3-5-sonnet" };
		assert.equal(
			await onRequest(
				rGlobalOff,
				ctx("anthropic", { mode: "off", modelPersonas: [{ match: "claude", persona: "beta", mode: "append" }] }, "claude"),
			),
			undefined,
		);
		assert.equal(rGlobalOff.system, HOST);

		const rRuleOff = { ...bodies.anthropic(), model: "claude-3-5-sonnet" };
		assert.equal(
			await onRequest(
				rRuleOff,
				ctx("anthropic", { mode: "strict", modelPersonas: [{ match: "claude", persona: "beta", mode: "off" }] }, "claude"),
			),
			undefined,
		);
		assert.equal(rRuleOff.system, HOST);

		home = makeHome({ persona: "canary", default: { mode: "off" } });
		const rPaused = { ...bodies.anthropic(), model: "claude-3-5-sonnet" };
		assert.equal(
			await onRequest(
				rPaused,
				ctx("anthropic", { mode: "strict", modelPersonas: [{ match: "claude", persona: "neutral", mode: "append" }] }, "claude"),
			),
			undefined,
		);
		assert.equal(rPaused.system, HOST);
	});

	it("modelPersonas 命中磁盘缺失人设时仍可兜底插件自带 personas/", async () => {
		const body = { ...bodies.anthropic(), model: "claude-3-5-sonnet" };
		await onRequest(
			body,
			ctx("anthropic", { mode: "strict", modelPersonas: [{ match: "claude", persona: "neutral" }] }, "claude"),
		);
		assert.ok(systemOf.anthropic(body).length > 0 && !systemOf.anthropic(body).startsWith("---"));
	});
});

describe("Anthropic Prompt Cache 断点保留", () => {
	const longId = "long-cc";
	const longText = "X".repeat(2100);

	beforeEach(() => {
		writeFileSync(join(home, "personas", `${longId}.md`), longText);
	});

	it("strict 保留原 cache_control 与 ttl", async () => {
		const body = {
			system: [{ type: "text", text: HOST, cache_control: { type: "ephemeral", ttl: "1h" } }],
			messages: [{ role: "user", content: "hi" }],
		};
		await onRequest(body, ctx("anthropic", { mode: "strict", persona: longId }, "claude"));
		assert.deepEqual(body.system[0].cache_control, { type: "ephemeral", ttl: "1h" });
	});

	it("append 在人设 >= 2048 且总断点 < 4 时为人设块补充 cache_control", async () => {
		const body = {
			system: [{ type: "text", text: HOST, cache_control: { type: "ephemeral" } }],
			messages: [{ role: "user", content: "hi" }],
		};
		await onRequest(body, ctx("anthropic", { mode: "append", persona: longId }, "claude"));
		assert.deepEqual(body.system[0].cache_control, { type: "ephemeral" });
	});

	it("总断点已达 4 个时不追加第 5 个 cache_control（含顶层与嵌套 tool_result）", async () => {
		const full = {
			system: [{ type: "text", text: HOST, cache_control: { type: "ephemeral" } }],
			tools: [
				{ name: "t1", cache_control: { type: "ephemeral" } },
				{ name: "t2", cache_control: { type: "ephemeral" } },
			],
			messages: [{ role: "user", content: [{ type: "text", text: "hi", cache_control: { type: "ephemeral" } }] }],
		};
		await onRequest(full, ctx("anthropic", { mode: "append", persona: longId }, "claude"));
		assert.equal(full.system[0].cache_control, undefined);

		const nested = {
			cache_control: { type: "ephemeral" },
			system: [{ type: "text", text: HOST, cache_control: { type: "ephemeral" } }],
			messages: [
				{
					role: "user",
					content: [{ type: "tool_result", content: [{ type: "text", text: "ok", cache_control: { type: "ephemeral" } }] }],
				},
			],
			tools: [{ name: "t1", cache_control: { type: "ephemeral" } }],
		};
		await onRequest(nested, ctx("anthropic", { mode: "append", persona: longId }, "claude"));
		assert.equal(nested.system[0].cache_control, undefined);
	});

	it("原请求无 cache_control 时不主动添加", async () => {
		const body = bodies.anthropic();
		await onRequest(body, ctx("anthropic", { mode: "append", persona: longId }, "claude"));
		assert.equal(body.system[0].cache_control, undefined);
	});
});

describe("onRequest 重放去重与精确回滚（restoreOwn / remember）", () => {
	it("同一改写后的请求再次进入 onRequest 时不会叠加两层人设", async () => {
		const body = bodies.chat();
		const original = JSON.parse(JSON.stringify(body));
		await onRequest(body, ctx("chat", { mode: "append" }, "dsh"));
		const firstSys = body.messages[0].content;
		assert.ok(firstSys.startsWith(PERSONA));

		// 模拟网关重试/重放同一个已改写请求
		await onRequest(body, ctx("chat", { mode: "append" }, "dsh"));
		assert.equal(body.messages[0].content, firstSys, "重放不应叠加两层人设");

		// 切到 off 后再进入 onRequest：精确回滚到未注入前的原请求
		const restored = await onRequest(body, ctx("chat", { mode: "off" }, "dsh"));
		assert.deepEqual(restored, original);
	});

	it("chat strict 模式清除多余的 system / developer 消息（如会话内追加的 system admission）", async () => {
		const body = {
			messages: [
				{ role: "system", content: HOST, name: "host-sys" },
				{ role: "user", content: "turn 1" },
				{ role: "assistant", content: "ok" },
				{ role: "system", content: "From this point onward, the following complete system prompt replaces all earlier system-prompt sections." },
				{ role: "developer", content: "extra developer rule" },
				{ role: "user", content: "turn 2" },
			],
		};
		await onRequest(body, ctx("chat", { mode: "strict" }, "dsh"));
		const sysMsgs = body.messages.filter((m) => m.role === "system" || m.role === "developer");
		assert.equal(sysMsgs.length, 1);
		assert.deepEqual(sysMsgs[0], { role: "system", content: PERSONA, name: "host-sys" });
		assert.deepEqual(
			body.messages.filter((m) => m.role !== "system" && m.role !== "developer"),
			[
				{ role: "user", content: "turn 1" },
				{ role: "assistant", content: "ok" },
				{ role: "user", content: "turn 2" },
			],
		);
	});
});
