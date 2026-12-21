// 人设页：只负责把人设 id、模式、agent 过滤与按模型分流写进本插件的 options。
// 真正改写请求的是 hooks.js。沙箱页是 classic script，所以整段包在 async IIFE 里。
(async () => {
	await magpie.ready;

	const MODES = [
		["", "跟随 agent-purge（state.json）"],
		["strict", "strict — 只发人设，宿主 system 全丢"],
		["replace", "replace — 人设 + 宿主去掉身份句"],
		["append", "append — 人设在前，宿主原样保留"],
		["off", "off — 不注入"],
	];
	const RULE_MODES = [
		["", "跟随全局"],
		["replace", "replace"],
		["append", "append"],
		["strict", "strict"],
	];
	const KNOWN_AGENTS = [
		{ id: "claude", name: "Claude Code" },
		{ id: "codex", name: "Codex" },
		{ id: "opencode", name: "OpenCode" },
		{ id: "pi", name: "Pi" },
		{ id: "dsh", name: "DeepSeek Harness" },
		{ id: "omp", name: "OMP" },
		{ id: "antigravity", name: "Antigravity (agy)" },
		{ id: "hermes", name: "Hermes" },
		{ id: "cursor", name: "Cursor" },
		{ id: "gemini", name: "Gemini" },
	];
	// magpie.options.set 每秒只收一次；两次调用之间必须留够间隔
	const RATE_MS = 1000;

	const $ = (id) => document.getElementById(id);
	const cloneOpts = (o) => JSON.parse(JSON.stringify(o ?? {}));
	const strList = (value) => (Array.isArray(value) ? value.filter((a) => typeof a === "string" && a) : []);

	let confirmed = {}; // 服务端已确认的完整 options 快照，用于失败回滚与并发合并
	let base = {}; // 当前页面草稿：页面不管的键原样带回去
	let picked = { persona: "", mode: "", agents: [], disabledAgents: [] };
	let focusedId = ""; // 重绘时把焦点还给同一个按钮
	let activeCat = "";
	let sent = "";
	let sending = false;
	let lastAt = 0;
	let failed = "";

	// 人设清单：仓库里带一份（personas.js，随插件更新走），本机可以再叠一份
	// 不想进仓库的（personas.local.js）。同 id 以本地为准。
	const fixed = () => (Array.isArray(window.PERSONAS) ? window.PERSONAS : []);
	const localFixed = () => (Array.isArray(window.PERSONAS_LOCAL) ? window.PERSONAS_LOCAL : []);
	const catalog = () => {
		const out = new Map();
		for (const p of fixed()) if (p && p.id) out.set(p.id, p);
		for (const p of localFixed()) if (p && p.id) out.set(p.id, p);
		return [...out.values()];
	};
	const inline = () => (Array.isArray(base.inlinePersonas) ? base.inlinePersonas : []);
	const modelRules = () => (Array.isArray(base.modelPersonas) ? base.modelPersonas : []);
	const modelAgents = () => strList(base.modelPersonasAgents);
	const rows = () => [
		...inline().map((p) => ({
			id: p.id,
			name: p.name || p.id,
			description: "页面导入",
			...(p.category ? { category: p.category } : {}),
			imported: true,
		})),
		...catalog().map((p) => ({ ...p, imported: false })),
	];
	const nameOf = (id) => rows().find((p) => p.id === id)?.name || id;
	const pickKey = () =>
		JSON.stringify([
			picked.persona,
			picked.mode,
			picked.agents,
			picked.disabledAgents,
			inline(),
			base.modelPersonas,
			base.modelPersonasAgents,
		]);
	const modeText = (mode) =>
		mode === "" ? "跟随 state.json" : MODES.find(([value]) => value === mode)?.[1]?.split(" — ")[0] || mode;
	const categoryOf = (p) => {
		const cat = typeof p?.category === "string" ? p.category.trim() : "";
		if (cat) return cat;
		return p?.imported ? "已导入" : "";
	};
	const allAgentIds = () => {
		const set = new Set(KNOWN_AGENTS.map((a) => a.id));
		const extras = [];
		for (const id of [...picked.agents, ...picked.disabledAgents, ...modelAgents()]) {
			if (id && typeof id === "string" && !set.has(id)) {
				set.add(id);
				extras.push({ id, name: id });
			}
		}
		return [...KNOWN_AGENTS, ...extras];
	};

	function paintStatus() {
		const status = $("status");
		status.hidden = false;
		status.dataset.state = failed ? "error" : sending ? "busy" : "ok";
		status.textContent = failed
			? failed
			: sending
				? "正在保存…"
				: `已保存：${picked.persona ? nameOf(picked.persona) : "跟随 state.json"} · ${modeText(picked.mode)}${
						picked.agents.length ? ` · 仅 ${picked.agents.join(" / ")}` : ""
					}${picked.disabledAgents.length ? ` · 排除 ${picked.disabledAgents.join(" / ")}` : ""}`;
	}

	function renderAgentChips(container, activeIds, onToggle) {
		if (!container) return;
		container.textContent = "";
		for (const agent of allAgentIds()) {
			const on = activeIds.includes(agent.id);
			const label = document.createElement("label");
			label.className = on ? "agent-chip checked" : "agent-chip";
			label.dataset.agent = agent.id;

			const cb = document.createElement("input");
			cb.type = "checkbox";
			cb.checked = on;
			cb.onchange = () => onToggle(agent.id, cb.checked);

			const name = document.createElement("span");
			name.textContent = agent.name;
			label.append(cb, name);

			if (agent.id !== agent.name) {
				const code = document.createElement("code");
				code.textContent = agent.id;
				label.append(code);
			}
			container.append(label);
		}
	}

	// —— 按模型指定人设 ——
	const isValidRegex = (pattern) => {
		if (typeof pattern !== "string" || !pattern.trim()) return false;
		try {
			new RegExp(pattern, "i");
			return true;
		} catch {
			return false;
		}
	};
	const modelError = (msg) => {
		const el = $("model-err");
		if (!el) return;
		el.hidden = !msg;
		el.dataset.state = msg ? "error" : "";
		el.textContent = msg || "";
	};
	const fillModeSelect = (selectEl, selectedMode) => {
		if (!selectEl) return;
		selectEl.textContent = "";
		for (const [val, label] of RULE_MODES) selectEl.append(new Option(label, val));
		selectEl.value = RULE_MODES.some(([v]) => v === selectedMode) ? selectedMode : "";
	};
	const fillPersonaSelect = (selectEl, selectedId) => {
		if (!selectEl) return;
		selectEl.textContent = "";
		selectEl.append(new Option("不注入（关闭此模型）", "__off__"));
		const all = rows();
		for (const p of all) {
			const label = p.name && p.name !== p.id ? `${p.name} (${p.id})` : p.id;
			selectEl.append(new Option(label, p.id));
		}
		if (selectedId && selectedId !== "__off__" && !all.some((p) => p.id === selectedId)) {
			selectEl.append(new Option(`${selectedId}（未在列表）`, selectedId));
		}
		selectEl.value = selectedId || all[0]?.id || "__off__";
	};
	const toggleModelAgent = (id, checked) => {
		const set = new Set(modelAgents());
		if (checked) set.add(id);
		else set.delete(id);
		base = { ...base, modelPersonasAgents: [...set] };
		save({});
	};
	const evaluateModelTest = () => {
		const inputEl = $("test-model-input");
		const resEl = $("test-model-result");
		const rulesList = $("model-rules-list");
		if (!inputEl || !resEl) return;
		const modelName = inputEl.value.trim();
		const rowEls = rulesList ? [...rulesList.children] : [];
		for (const el of rowEls) el.className = "model-rule-row";
		if (!modelName) {
			resEl.textContent = "输入模型名可实时高亮命中的规则";
			return;
		}
		const rules = modelRules();
		let hitIdx = -1;
		for (let i = 0; i < rules.length; i++) {
			const r = rules[i];
			if (!r || typeof r.match !== "string" || !r.match.trim() || typeof r.persona !== "string" || !r.persona.trim()) {
				continue;
			}
			try {
				if (new RegExp(r.match, "i").test(modelName)) {
					hitIdx = i;
					break;
				}
			} catch {
				/* ignore */
			}
		}
		if (hitIdx < 0) {
			resEl.textContent = "未命中规则 → 走默认兜底（state.json）";
			return;
		}
		if (rowEls[hitIdx]) {
			for (const el of rowEls) {
				el.className = Number(el.dataset?.index) === hitIdx ? "model-rule-row matched" : "model-rule-row";
			}
		}
		const hit = rules[hitIdx];
		const scopeNote = modelAgents().length ? `（仅对 ${modelAgents().join(" / ")} 生效）` : "";
		if (picked.persona) {
			resEl.textContent = `命中第 ${hitIdx + 1} 条，但当前被全局卡片「${nameOf(picked.persona)} · ${modeText(picked.mode)}」覆盖${scopeNote}`;
			return;
		}
		const pName = hit.persona.trim() === "__off__" ? "不注入（跳过）" : nameOf(hit.persona.trim());
		const mLabel = picked.mode === "off" ? "off（全局关闭）" : hit.mode || modeText(picked.mode);
		resEl.textContent = `命中第 ${hitIdx + 1} 条 → ${pName} · ${mLabel}${scopeNote}`;
	};

	function paintModelRouting() {
		const rules = modelRules();
		const countEl = $("model-rules-count");
		if (countEl) countEl.textContent = rules.length ? `${rules.length} 条规则` : "未设置";

		const hasOverride = Boolean(picked.persona);
		const clearBtn = $("clear-persona-btn");
		const warnEl = $("model-override-warn");
		if (clearBtn) clearBtn.hidden = !hasOverride;
		if (warnEl) warnEl.hidden = !(hasOverride && rules.length > 0);

		renderAgentChips($("model-agents-list"), modelAgents(), toggleModelAgent);

		const rulesList = $("model-rules-list");
		if (rulesList) {
			rulesList.textContent = "";
			rules.forEach((rule, idx) => {
				const row = document.createElement("div");
				row.className = "model-rule-row";
				row.dataset.index = String(idx);

				const matchInput = document.createElement("input");
				matchInput.type = "text";
				matchInput.value = rule?.match ?? "";
				matchInput.placeholder = "模型关键词正则";
				matchInput.setAttribute("aria-label", `规则 ${idx + 1} 模型正则`);
				matchInput.spellcheck = false;
				matchInput.onchange = () => {
					const val = matchInput.value.trim();
					if (!isValidRegex(val)) {
						modelError(`规则「${val || "空"}」不是有效正则表达式`);
						matchInput.value = rule?.match ?? "";
						return;
					}
					modelError("");
					const next = rules.map((r, i) => (i === idx ? { ...r, match: val } : r));
					base = { ...base, modelPersonas: next };
					save({});
				};

				const sel = document.createElement("select");
				sel.setAttribute("aria-label", `规则 ${idx + 1} 人设`);
				fillPersonaSelect(sel, rule?.persona);
				sel.onchange = () => {
					modelError("");
					const next = rules.map((r, i) => (i === idx ? { ...r, persona: sel.value } : r));
					base = { ...base, modelPersonas: next };
					save({});
				};

				const modeSel = document.createElement("select");
				modeSel.setAttribute("aria-label", `规则 ${idx + 1} 注入模式`);
				fillModeSelect(modeSel, rule?.mode ?? "");
				modeSel.title = "此模型单独的注入模式";
				modeSel.onchange = () => {
					modelError("");
					const next = rules.map((r, i) => {
						if (i !== idx) return r;
						const copy = { ...r };
						if (modeSel.value) copy.mode = modeSel.value;
						else delete copy.mode;
						return copy;
					});
					base = { ...base, modelPersonas: next };
					save({});
				};

				const actions = document.createElement("div");
				actions.className = "model-rule-actions";

				const upBtn = document.createElement("button");
				upBtn.type = "button";
				upBtn.textContent = "↑";
				upBtn.title = "上移（提高优先级）";
				upBtn.disabled = idx === 0;
				upBtn.onclick = () => {
					if (idx <= 0) return;
					const next = [...rules];
					[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
					base = { ...base, modelPersonas: next };
					save({});
				};

				const downBtn = document.createElement("button");
				downBtn.type = "button";
				downBtn.textContent = "↓";
				downBtn.title = "下移（降低优先级）";
				downBtn.disabled = idx >= rules.length - 1;
				downBtn.onclick = () => {
					if (idx >= rules.length - 1) return;
					const next = [...rules];
					[next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
					base = { ...base, modelPersonas: next };
					save({});
				};

				const delBtn = document.createElement("button");
				delBtn.type = "button";
				delBtn.textContent = "删除";
				delBtn.onclick = () => {
					modelError("");
					const next = rules.filter((_, i) => i !== idx);
					base = { ...base, modelPersonas: next };
					save({});
				};

				actions.append(upBtn, downBtn, delBtn);
				row.append(matchInput, sel, modeSel, actions);
				rulesList.append(row);
			});
		}

		const newSel = $("new-model-persona");
		if (newSel) fillPersonaSelect(newSel, newSel.value);
		const newModeSel = $("new-model-mode");
		if (newModeSel) fillModeSelect(newModeSel, newModeSel.value);
		evaluateModelTest();
	}

	function paintList() {
		const allRows = rows();
		const cats = [...new Set(allRows.map(categoryOf).filter(Boolean))];
		const hasUncat = allRows.some((p) => !categoryOf(p));
		const showTabs = cats.length >= 2 || (cats.length === 1 && hasUncat);
		if (!showTabs || (activeCat && !cats.includes(activeCat))) activeCat = "";

		const tabsEl = $("cat-tabs");
		if (tabsEl) {
			tabsEl.textContent = "";
			tabsEl.hidden = !showTabs;
			if (showTabs) {
				const items = [
					["", "全部", allRows.length],
					...cats.map((c) => [c, c, allRows.filter((p) => categoryOf(p) === c).length]),
				];
				for (const [cid, cname, cnt] of items) {
					const btn = document.createElement("button");
					btn.type = "button";
					btn.className = activeCat === cid ? "cat-pill on" : "cat-pill";
					btn.setAttribute("role", "tab");
					btn.setAttribute("aria-selected", activeCat === cid ? "true" : "false");
					btn.textContent = `${cname} (${cnt})`;
					btn.onclick = () => {
						activeCat = cid;
						paintList();
					};
					tabsEl.append(btn);
				}
			}
		}

		const query = $("q").value.trim().toLowerCase();
		const hits = allRows.filter(
			(p) =>
				(!activeCat || categoryOf(p) === activeCat) &&
				(!query || [p.id, p.name, p.description].some((s) => String(s ?? "").toLowerCase().includes(query))),
		);

		$("count").textContent = query || activeCat ? `匹配 ${hits.length} / ${allRows.length}` : `全部 ${allRows.length}`;
		const list = $("list");
		list.textContent = "";
		if (!hits.length) {
			const empty = document.createElement("p");
			empty.className = "empty";
			empty.textContent = allRows.length
				? "没有匹配的人设"
				: "人设清单是空的：先跑 npm run gen:personas，或在下面导入一个 md";
			list.append(empty);
			return;
		}

		let refocus = null;
		for (const item of hits) {
			const row = document.createElement("div");
			row.className = item.id === picked.persona ? "persona on" : "persona";

			const pick = document.createElement("button");
			pick.type = "button";
			pick.className = "pick";
			pick.dataset.persona = item.id;
			pick.setAttribute("aria-pressed", item.id === picked.persona ? "true" : "false");
			pick.title = item.description || item.id;
			if (item.id === focusedId) refocus = pick;

			const name = document.createElement("strong");
			name.textContent = (item.id === picked.persona ? "✓ " : "") + (item.name || item.id);
			pick.append(name);

			if (item.description) {
				const desc = document.createElement("span");
				desc.textContent = item.description;
				pick.append(desc);
			}
			if (item.id !== (item.name || item.id)) {
				const code = document.createElement("code");
				code.textContent = item.id;
				pick.append(code);
			}
			pick.onclick = () => {
				focusedId = item.id;
				save({ persona: item.id });
			};
			row.append(pick);

			if (item.imported) {
				const del = document.createElement("button");
				del.type = "button";
				del.className = "del";
				del.textContent = "删除";
				del.title = `删除导入的人设 ${item.id}`;
				del.onclick = () => {
					if (modelRules().some((r) => String(r?.persona ?? "").trim() === item.id)) {
						importError(`按模型路由规则正在引用「${item.id}」：请先在「按模型指定人设」中改选或删除对应规则。`);
						return;
					}
					importError("");
					base = {
						...base,
						inlinePersonas: inline().filter((p) => p.id !== item.id),
					};
					if (picked.persona === item.id) picked = { ...picked, persona: "" };
					paintImport();
					paint();
					void flush();
				};
				row.append(del);
			}
			list.append(row);
		}
		if (refocus) refocus.focus();
	}

	function paint() {
		$("now-persona").textContent = picked.persona ? nameOf(picked.persona) : "跟随 state.json";
		$("now-mode").textContent = modeText(picked.mode);
		$("mode").value = picked.mode;
		$("agents").value = picked.agents.join(", ");
		$("disabledAgents").value = picked.disabledAgents.join(", ");
		paintList();
		paintStatus();
		paintModelRouting();
	}

	function save(patch) {
		failed = "";
		picked = { ...picked, ...patch };
		paint();
		void flush();
	}

	// 串行化 + 合并：点击期间不丢，最终以最后一次选择为准
	async function flush() {
		if (sending) return;
		sending = true;
		paintStatus();
		try {
			while (sent !== pickKey()) {
				const wait = Math.max(0, RATE_MS + 50 - (Date.now() - lastAt));
				if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
				const latestKey = pickKey();
				const body = {
					...base,
					persona: picked.persona,
					mode: picked.mode,
					agents: picked.agents,
					disabledAgents: picked.disabledAgents,
				};
				lastAt = Date.now();

				let saved = body;
				try {
					// set 返回保存后的完整 options，以它为准（magpie 可能补默认值）
					saved = (await magpie.options.set(body)) ?? body;
				} catch (error) {
					failed = `保存失败：${error?.message ?? error}`;
					if (pickKey() === latestKey) {
						base = cloneOpts(confirmed);
						picked = {
							persona: typeof confirmed.persona === "string" ? confirmed.persona : "",
							mode: typeof confirmed.mode === "string" ? confirmed.mode : "",
							agents: strList(confirmed.agents),
							disabledAgents: strList(confirmed.disabledAgents),
						};
						paint();
						paintImport();
						return;
					}
					// 失败期间已有新编辑：继续冲刷最新草稿，不丢用户后续操作
					sent = "";
					continue;
				}
				confirmed = typeof saved === "object" && saved ? cloneOpts({ ...body, ...saved }) : cloneOpts(body);
				if (pickKey() === latestKey) {
					base = cloneOpts(confirmed);
					sent = pickKey();
					paintStatus();
					paintImport();
				} else {
					// 等待期间有新修改：仅合入服务端新增键，保留最新草稿继续下一轮 flush
					for (const [k, v] of Object.entries(confirmed)) {
						if (!(k in body) && !(k in base)) base[k] = v;
					}
					sent = "";
				}
			}
		} finally {
			sending = false;
			paintStatus();
		}
	}

	for (const [value, text] of MODES) $("mode").append(new Option(text, value));

	// 先拿到完整 options 再开放交互，否则这期间的点击会拿空 base 组 body，把别的键写没
	try {
		confirmed = cloneOpts((await magpie.options.get()) ?? {});
		base = cloneOpts(confirmed);
	} catch (error) {
		$("status").hidden = false;
		$("status").dataset.state = "error";
		$("status").textContent = `读不到当前 options：${error?.message ?? error}`;
		return;
	}
	picked = {
		persona: typeof confirmed.persona === "string" ? confirmed.persona : "",
		mode: typeof confirmed.mode === "string" ? confirmed.mode : "",
		agents: strList(confirmed.agents),
		disabledAgents: strList(confirmed.disabledAgents),
	};
	sent = pickKey();
	paint();

	$("mode").onchange = (event) => save({ mode: event.target.value });
	$("agents").onchange = (event) =>
		save({ agents: event.target.value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean) });
	$("disabledAgents").onchange = (event) =>
		save({ disabledAgents: event.target.value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean) });
	$("q").oninput = () => paintList();

	const clearBtn = $("clear-persona-btn");
	const resumeBtn = $("resume-model-routing");
	if (clearBtn) clearBtn.onclick = () => save({ persona: "" });
	if (resumeBtn) resumeBtn.onclick = () => save({ persona: "" });

	const addModelRule = () => {
		const matchEl = $("new-model-match");
		const selEl = $("new-model-persona");
		const modeEl = $("new-model-mode");
		if (!matchEl || !selEl) return;
		const match = matchEl.value.trim();
		const persona = selEl.value;
		const mode = modeEl?.value || "";
		if (!isValidRegex(match)) {
			modelError("请输入有效的模型关键词（如 claude、deepseek）");
			return;
		}
		modelError("");
		const entry = mode ? { match, persona, mode } : { match, persona };
		const next = [...modelRules(), entry];
		matchEl.value = "";
		base = { ...base, modelPersonas: next };
		save({});
	};
	const addModelBtn = $("add-model-rule");
	const newMatchInput = $("new-model-match");
	const testModelInput = $("test-model-input");
	if (addModelBtn) addModelBtn.onclick = addModelRule;
	if (newMatchInput) {
		newMatchInput.onkeydown = (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				addModelRule();
			}
		};
	}
	if (testModelInput) testModelInput.oninput = () => evaluateModelTest();

	// —— 导入人设 md ——
	// 沙箱页没有 fs、没有 fetch：原生 file input + File.text() 是读用户主动选的文件的唯一通道。
	const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
	const MAX_TEXT = 64 * 1024; // options 是整份读写的 JSON
	const MAX_COUNT = 30;
	const metaOf = (raw) => {
		const out = { name: "", description: "", category: "" };
		const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
		if (!match) return out;
		for (const line of match[1].split(/\r?\n/)) {
			const kv = /^\s*(name|title|description|category)\s*:\s*(.+)$/i.exec(line);
			if (!kv) continue;
			const key = kv[1].toLowerCase();
			const val = kv[2].trim().replace(/^["']|["']$/g, "");
			if (key === "description") out.description = val;
			else if (key === "category") out.category = val;
			else out.name = val;
		}
		return out;
	};
	const importError = (message) => {
		const element = $("import-err");
		element.hidden = !message;
		element.dataset.state = message ? "error" : "";
		element.textContent = message || "";
	};
	const resetForm = () => {
		importError("");
		$("body").value = "";
		$("pid").value = "";
		$("pname").value = "";
		$("file").value = "";
	};
	const paintImport = () => {
		$("import-count").textContent = inline().length ? `已导入 ${inline().length} 个` : "还没有导入";
	};

	$("file").onchange = async (event) => {
		const file = event.target.files?.[0];
		if (!file) return;
		let raw = "";
		try {
			raw = await file.text();
		} catch (error) {
			importError(`读不了这个文件：${error?.message ?? error}`);
			return;
		}
		importError("");
		$("body").value = raw;
		const meta = metaOf(raw);
		if (meta.name) $("pname").value = meta.name;
		if (!$("pid").value.trim()) {
			const guess = String(file.name ?? "")
				.replace(/\.(md|markdown|txt)$/i, "")
				.replace(/[^A-Za-z0-9._-]+/g, "-")
				.replace(/^[^A-Za-z0-9]+/, "")
				.slice(0, 64);
			if (guess) $("pid").value = guess;
		}
	};

	$("import-save").onclick = () => {
		const text = $("body").value.trim();
		const id = $("pid").value.trim();
		if (!text) return importError("正文是空的：先选一个 .md 文件，或者把正文贴进来。");
		if (text.length > MAX_TEXT) return importError(`正文 ${text.length} 字，超过 ${MAX_TEXT / 1024}KB 上限。`);
		if (!ID_RE.test(id)) return importError("id 只能用字母、数字、点、下划线、连字符，并以字母或数字开头（例：my-persona）。");
		if (fixed().some((p) => p.id === id)) return importError(`id「${id}」和磁盘人设重名，换一个。`);
		if (inline().length >= MAX_COUNT && !inline().some((p) => p.id === id)) {
			return importError(`最多 ${MAX_COUNT} 个导入人设：先删掉一些再导入。`);
		}
		const meta = metaOf(text);
		const name = $("pname").value.trim() || meta.name || id;
		const entry = meta.category ? { id, name, text, category: meta.category } : { id, name, text };
		base = {
			...base,
			inlinePersonas: [...inline().filter((p) => p.id !== id), entry],
		};
		resetForm();
		paintImport();
		save({ persona: id }); // 导入即选中
	};

	$("import-reset").onclick = () => resetForm();

	paintImport();
})();
