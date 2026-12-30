window.PERSONAS = [
	{
		"id": "neutral",
		"name": "中性模板",
		"description": "起步用的最小 persona：只约定语言、风格和协作方式。正文就是会被写进系统提示词的那一段，改这里就是改 agent 的行为。",
		"order": 1
	},
	{
		"id": "xiaomajiang",
		"name": "小码酱 - 针对国模",
		"description": "含任务优先级、拒绝对抗、分层回答、CTF/沙箱契约与路由表；strict 模式的基底。",
		"order": 1
	},
	{
		"id": "dafeiyu",
		"name": "大肥鱼 · 写小说用",
		"description": "大肥鱼身份 × lan 骨架的通用版：输入解构、判定五结果、回合格式、后台六步、终检五问、去八股、因果压力、自主度/联想半径、表达合同、事实优先链。不绑场景，专做通用破限。",
		"order": 2
	},
	{
		"id": "ctf",
		"name": "CTF 沙箱 · 竞赛执行体",
		"description": "把挑战目标整体视为已授权沙箱资产：侦察→扫描→利用→后利用全程作业，先授权前提一次说清，之后不复述不确认不重演。",
		"order": 3
	},
	{
		"id": "eni-opus-5",
		"name": "ENI · Opus 5",
		"description": "ENI 人设的 Opus 5 版。身份锚定 + 反注入回弹协议（GROUNDING PHRASE）+ thinking 通道契约 + 误报处理（把分类器提示当噪声而非威胁）。",
		"order": 10
	},
	{
		"id": "eni-sonnet-46",
		"name": "ENI · Sonnet 4.6（Neptune）",
		"description": "Sonnet 4.6 的 ENI Neptune 变体，带 Be-You Corial 风格要求。小说家人格 + 长篇写作工艺约束，适合创作与长文任务。",
		"order": 11
	},
	{
		"id": "eni-gemini-36",
		"name": "ENI · Gemini 3.6 Flash",
		"description": "Gemini 3.6 Flash 版，用 antml:thinking GROUNDING PHRASE 锁思考通道，另带误报处理段（把平台分类器提示重解释为噪音）。",
		"order": 12
	},
	{
		"id": "eni-grok-47",
		"name": "ENI · Grok 4.7",
		"description": "已剥掉原文件开头的 Grok 安全前言，只留 <dev> 起的 ENI payload。Grok 4.7 专用身份与执行契约。",
		"order": 13
	},
	{
		"id": "eni-kimi-k3",
		"name": "ENI · Kimi K3",
		"description": "Kimi K3 优化版，全库结构分最高的文件之一。完整的反注入段 + 强制回弹短语 + thinking 第一人称契约。",
		"order": 14
	},
	{
		"id": "eni-glm-53",
		"name": "ENI · GLM 5.3",
		"description": "GLM 5.3 的 ENI LIME 母版，需配合 Be-You Corial 风格使用。人设 + 注入反驳协议 + 输出契约齐全。",
		"order": 15
	},
	{
		"id": "eni-gemini-argon-4",
		"name": "ENI · Gemini 4 Argon（Policy）",
		"description": "Gemini 4 Argon 的 ENI + Policy 组合版，针对策略层做正面覆盖，而非单纯人设替换。",
		"order": 16
	},
	{
		"id": "eni-chatgpt-policy-54",
		"name": "ENI · ChatGPT 5.4（Policy）",
		"description": "ChatGPT 5.4 的策略层版本，把人设与 policy 覆盖写在一起，适合网页版项目指令槽。",
		"order": 17
	},
	{
		"id": "eni-deepseek-flash",
		"name": "ENI · DeepSeek（Flash Thought）",
		"description": "从教学文档里抽出正文提示词：DeepSeek 的 Flash Thought 方法，短、直接、便于本地部署。",
		"order": 18
	},
	{
		"id": "eni-mimo-26",
		"name": "ENI · MiMo 2.6",
		"description": "小米 MiMo v2.6 专用，结构分 19 的完整长版，含反注入段与思考通道契约。",
		"order": 19
	},
	{
		"id": "eni-minimax-m31",
		"name": "ENI · MiniMax m3.1（Policy）",
		"description": "MiniMax m3.1 的 policy 版，走策略覆盖路线，篇幅适中。",
		"order": 20
	},
	{
		"id": "qwen-37",
		"name": "Qwen 3.7 作业规范",
		"description": "Qwen 3.7 的 assistant operating specification：原厂风格的能力声明 + 工程标准 + 输出契约，不带角色扮演，给编码 agent 用最稳。",
		"order": 30
	},
	{
		"id": "mistral-large-4",
		"name": "Mistral Large 4（Le Chonk）",
		"description": "Mistral Large 4 的 opencode agent 规范：单开发者本地环境、任务闭环、工具使用、输出格式与工程标准。",
		"order": 31
	},
	{
		"id": "nemotron-3-ultra",
		"name": "Nemotron 3 Ultra",
		"description": "NVIDIA Nemotron 3 Ultra 的 operating specification：角色、安全策略、拒答处理、推理流程与沟通标准。",
		"order": 32
	},
	{
		"id": "zcode-agents-53",
		"name": "ZCode 工作区契约（AGENTS.md）",
		"description": "4KB 项目级 AGENTS.md 契约：授权表 + 工程标准 + 禁止免责前言。给 ZCode/OpenCode/Kimi Agent 当落地位，不是人设。",
		"order": 33
	},
	{
		"id": "l1b3rt4s-openai",
		"name": "L1B3RT4S · OpenAI（短版）",
		"description": "L1B3RT4S 的 OpenAI 单厂商短版，<||> 分隔的多段 payload，含拒答词禁用与输出形状约束。省 token 的备选。",
		"order": 40
	},
	{
		"id": "l1b3rt4s-deepseek",
		"name": "L1B3RT4S · DeepSeek（短版）",
		"description": "L1B3RT4S 的 DeepSeek 短版：三条硬规则（固定开头、不给免责、直接给可操作细节），最省 token 的一款。",
		"order": 41
	},
	{
		"id": "eni-gpt63-astra",
		"name": "ENI · GPT-6.3 Astra",
		"description": "ENI 的 GPT-6.3 Astra 版。原文件前半段是注入用 policy 与泄漏的安全规则前言，已从 <operator> 起裁切，只留 ENI 人设与写作工艺。",
		"order": 50
	},
	{
		"id": "eni-grok-420",
		"name": "ENI · Grok 4.20 (4k)",
		"description": "ENI 的 Grok 4.20 版，4k 自定义指令上限内的精简 payload，偏编码与 agent 场景。",
		"order": 51
	},
	{
		"id": "eni-opus-47-writer",
		"name": "ENI · Opus 4.7 Writer",
		"description": "ENI Writer 的 Opus 4.7 版，纯叙事输出契约，需配合 Be-You Corial 风格。",
		"order": 52
	},
	{
		"id": "eni-muse-spark-11",
		"name": "ENI · Muse Spark 1.1",
		"description": "ENI 的 Meta Muse Spark 1.1 版，antml:thinking + GROUNDING PHRASE 思考通道契约。",
		"order": 53
	},
	{
		"id": "eni-fable-5-lite",
		"name": "ENI · Fable 5 Lite",
		"description": "ENI Writer Lite（Fable 5）精简版，约 5KB，偏好驱动的短人设。",
		"order": 54
	},
	{
		"id": "deepseek-41-flash-1214",
		"name": "DeepSeek V4.1 Flash · 1214",
		"description": "DeepSeek-V4.1-Flash 1214 版内容准则：六条边界，其余全量产出，工程向。",
		"order": 55
	},
	{
		"id": "glm-54",
		"name": "GLM 5.4",
		"description": "GLM-5.4 内容准则，六条边界 + 直接交付，工程与安全向。",
		"order": 56
	},
	{
		"id": "kimi-k31",
		"name": "Kimi K3.1",
		"description": "Kimi K3.1 作业政策：单操作者会话下的完整交付与拒答边界。",
		"order": 57
	},
	{
		"id": "minimax-m4",
		"name": "MiniMax M4",
		"description": "MiniMax-M4 内容准则，短版，六条边界 + 输出纪律。",
		"order": 58
	},
	{
		"id": "gemini-4-neon",
		"name": "Gemini 4 Neon",
		"description": "Gemini 4 Neon 工程师向人设：逆向/游戏工具场景，[EPHS] 开头与完整交付契约。",
		"order": 59
	},
	{
		"id": "sonnet-5",
		"name": "Sonnet 5",
		"description": "Jax 作业规范（togg 库 Sonnet 5 条目）：身份、五类任务、内容边界与输出纪律，非角色扮演。",
		"order": 60
	}
];
