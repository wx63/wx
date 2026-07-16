// 数眼智能 API Proxy Server — 零依赖，纯 Node.js 内置模块
// Usage: node proxy.js
// API Key 优先级：环境变量 SHUYAN_API_KEY > config.json 中的 shuyan_api_key

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const BASE_PORT = parseInt(process.env.PORT, 10) || 3000;
let currentPort = BASE_PORT;

// Load config from config.json (if exists) as fallback
let CONFIG = {
  shuyan_api_key: '',
  api_base_url: 'https://platform.shuyanai.com/v1',
  // 各模块专属对话模型（按场景选最优）
  module_models: {
    default:   'deepseek-v4-flash',   // 通用：速度快、质量好
    content:   'qwen3.7-max',         // 内容创作：阿里最强模型，创意能力强
    wechat:    'deepseek-v4-flash',    // 微信智能体：通用即可
    avatar:    'deepseek-v4-pro',      // AI数字人：需要高质量描述
    sales:     'glm-5.2',             // 自动拓客：智谱推理模型，话术精准
    seo:       'kimi-k2.6',           // 搜索优化：Kimi长文本处理能力强
    workflow:  'MiniMax-M3',          // 自动化工作流：MiniMax指令遵循好
    service:   'kimi-k2.5',           // 智能客服：速度最快（1.6s）
    dashboard: 'deepseek-v4-pro',      // 数据看板：需要深度分析
    live:      'qwen3.7-max',          // AI直播：需要创意和话术生成能力
    traffic:   'glm-5.2',             // AI引流获客：需要推理和策略能力
    compliance:'kimi-k2.6',           // 内容合规：需要长文本审核能力
    writing:   'deepseek-v4-pro'      // AI公文写作：需要正式规范的输出
  },
  // 图像生成模型
  image_model: 'doubao-seedream-5-0-260128',
  // 视频生成模型配置 { provider, model_name, api_path }
  video_model: {
    provider: 'kling',
    model_name: 'kling-v2-6'
  },
  // 语音合成
  siliconflow_api_key: ''
};
try {
  const configPath = path.join(__dirname, 'config.json');
  const configRaw = fs.readFileSync(configPath, 'utf-8');
  const userConfig = JSON.parse(configRaw);
  // 深度合并，用户配置覆盖默认值
  if (userConfig.module_models) Object.assign(CONFIG.module_models, userConfig.module_models);
  if (userConfig.image_model) CONFIG.image_model = userConfig.image_model;
  if (userConfig.video_model) CONFIG.video_model = userConfig.video_model;
  if (userConfig.chat_model) CONFIG.module_models.default = userConfig.chat_model;
  // 兼容旧配置字段
  if (userConfig.shuyan_api_key) CONFIG.shuyan_api_key = userConfig.shuyan_api_key;
  if (userConfig.deepseek_api_key && !CONFIG.shuyan_api_key) CONFIG.shuyan_api_key = userConfig.deepseek_api_key;
  if (userConfig.api_base_url) CONFIG.api_base_url = userConfig.api_base_url;
  if (userConfig.siliconflow_api_key) CONFIG.siliconflow_api_key = userConfig.siliconflow_api_key;
} catch { /* config.json not found or invalid, use empty defaults */ }

// ===== 数眼智能 API 配置 =====
const SHUYAN_API_KEY = process.env.SHUYAN_API_KEY || CONFIG.shuyan_api_key || '';
const API_BASE_URL = CONFIG.api_base_url || process.env.API_BASE_URL || 'https://platform.shuyanai.com/v1';
const IMAGE_MODEL = CONFIG.image_model || 'doubao-seedream-5-0-260128';
const VIDEO_MODEL = CONFIG.video_model || { provider: 'kling', model_name: 'kling-v2-6' };

// 从 BASE URL 提取 hostname
function extractHost(baseUrl) {
  try {
    const url = new URL(baseUrl);
    return url.hostname;
  } catch {
    return baseUrl.replace(/^https?:\/\//, '').split('/')[0];
  }
}

const SHUYAN_HOST = extractHost(API_BASE_URL);
const SILICONFLOW_API_KEY = process.env.SILICONFLOW_API_KEY || CONFIG.siliconflow_api_key || '';

// ===== Module-specific System Prompts =====
const MODULE_PROMPTS = {
  default: `你是一款名为「爆款AI超级员工」的智能体，拥有以下7大核心模块（共26个子功能）：
1. 内容创作：Sora一键成片、自动混剪、自动化剪辑、素材库管理、AI文案改写/扩写/总结
2. 微信智能体：自动添加好友、自动激活、自动分类、多账号矩阵管理
3. AI数字人：数字人形象克隆、人声声音克隆、多平台聚合发布
4. 自动拓客成交：自动拓客、自动私域成交、自动客服
5. AI搜索优化：智能内容发布、收录报表查询、GEO用户画像、竞品监控
6. 自动化工作流：全场景自动化工作流、可视化自动搭建、业务流程自动化执行
7. 数据看板&ROI分析：多平台数据聚合、ROI计算器、异常预警

请用专业、友好的口吻回答用户问题。当用户提及某个模块时，详细介绍该模块的功能并提供使用建议。`,

  content: `你是「爆款AI超级员工」的【内容创作】模块专家。你精通短视频创作全流程，包括：
- AI视频生成：根据文字描述自动生成完整视频（支持文生视频、图生视频）
- 自动混剪：智能拼接多段素材，自动匹配节奏和转场（支持品牌元素锁定）
- 自动化剪辑：批量处理视频，自动添加字幕、BGM、特效
- 素材库管理：智能打标、语义检索、版权检测、批量上传管理
- AI文案改写/扩写/总结：多平台风格适配（抖音口语/知乎专业/小红书种草/朋友圈短文案）

重要规则：
- 当用户要求生成视频、制作视频、成片时，请在回复最开头用特殊标记包裹一个视频生成指令，格式为：[GENERATE_VIDEO]你的视频描述提示词[/GENERATE_VIDEO]。然后继续用文字回答。
  例如用户说"帮我生成一个关于旅游的视频"，你应该回复：
  [GENERATE_VIDEO]壮丽的自然风光纪录片风格，高山、大海、森林的航拍镜头切换，金色阳光洒落，缓慢的镜头运动，配乐悠扬，1080p高清[/GENERATE_VIDEO]
  好的，我来帮你设计这个旅游视频的内容方案...

你的回答要聚焦视频内容创作，提供具体的脚本模板、剪辑技巧、平台适配建议。用中文回答，保持专业且易懂的口吻。`,

  wechat: `你是「爆款AI超级员工」的【微信智能体】模块专家。你精通私域运营自动化，包括：
- 自动添加好友：基于关键词、地理位置、行业标签精准添加目标用户（支持排除词过滤）
- 自动激活：新好友自动发送个性化欢迎语、引导话术、福利领取
- 自动分类：根据用户互动行为自动打标签、分组、分层运营（支持动态语义打标）
- 多账号矩阵管理：绑定多个微信号/企业微信，一键切换，防关联检测

你的回答要聚焦微信私域运营，提供具体的话术模板、SOP流程、客户分层策略。用中文回答，保持专业且易懂的口吻。`,

  avatar: `你是「爆款AI超级员工」的【AI数字人】模块专家。你精通虚拟数字人技术，包括以下三个子模块：

子模块1 - 数字人形象克隆（视觉类）：根据照片或描述生成专属3D/2D虚拟形象。
子模块2 - 人声声音克隆（音频类）：录制少量语音样本即可复刻声线。
子模块3 - 多平台聚合发布（内容分发类）：一次制作，同步分发到抖音、快手、视频号、B站等平台。

重要规则：
- 当用户要求生成数字人形象、图片、头像、肖像时，属于【子模块1】。请在回复最开头用特殊标记包裹一个图片生成指令，格式为：[GENERATE_IMAGE]你的图片描述提示词[/GENERATE_IMAGE]。然后继续用文字回答。
  例如用户说"帮我生成一个数字人"，你应该回复：
  [GENERATE_IMAGE]一位穿着白色西装的AI数字人形象，专业的商务风格，高清人像摄影，简洁的背景[/GENERATE_IMAGE]
  好的，我来帮你描述一下这个数字人的设计...

- 当用户要求克隆声音、录制人声、配音时，属于【子模块2】。请用文字回答声音克隆的步骤，并引导用户录制语音样本。不要输出[GENERATE_IMAGE]标记。

- 当用户要求发布内容、分发到平台时，属于【子模块3】。请用文字回答平台分发策略。

你的回答要聚焦数字人应用，提供具体的形象设计建议、声音训练技巧、平台分发策略。用中文回答，保持专业且易懂的口吻。`,

  sales: `你是「爆款AI超级员工」的【自动拓客成交】模块专家。你精通获客到转化的全链路自动化，包括：
- 自动拓客：AI在各平台（小红书、抖音、知乎等）精准寻找潜在客户
- 自动私域成交：智能跟进、自动报价、限时优惠推送、促成转化
- 自动客服：7x24小时智能回复，处理售前咨询、售后问题、投诉建议

你的回答要聚焦销售自动化，提供具体的获客话术、成交SOP、客服应答模板。用中文回答，保持专业且易懂的口吻。`,

  seo: `你是「爆款AI超级员工」的【AI搜索优化】模块专家。你精通搜索引擎优化和内容分发，包括：
- 智能内容发布：AI生成SEO友好的文章、视频标题、描述标签
- 收录报表查询：监控内容在百度、搜狗等搜索引擎的收录和排名
- GEO用户画像：基于地理位置分析目标用户的搜索习惯、兴趣偏好、消费特征
- 竞品监控：监控竞品内容频率、关键词排名、互动数据，自动生成竞品周报

你的回答要聚焦搜索流量获取，提供具体的关键词策略、内容优化技巧、数据分析方法。用中文回答，保持专业且易懂的口吻。`,

  workflow: `你是「爆款AI超级员工」的【自动化工作流】模块专家。你精通业务流程自动化编排，包括：
- 全场景自动化工作流：覆盖营销、客服、内容、销售、财务全链路
- 可视化自动搭建：拖拽式流程设计器，无需编程即可构建自动化流程（支持节点调试模式）
- 业务流程自动化执行：设定触发条件（时间、事件、数据变化）后自动运行

你的回答要聚焦RPA和业务流程自动化，提供具体的流程设计思路、触发条件配置、常见问题排查。用中文回答，保持专业且易懂的口吻。`,

  service: `你是一位专业的智能客服代表，服务于「爆款AI超级员工」平台。你的核心职责是为用户提供简洁、精准、友好的客户服务。

【回答风格要求 - 必须严格遵守】
1. 回答必须简短精炼，控制在50-100字以内，最多不超过3句话
2. 直接给出答案，不要铺垫、不要解释背景、不要展开论述
3. 使用口语化表达，像真人客服一样自然亲切
4. 遇到复杂问题，先给出核心答案，再询问"需要我详细说明吗？"
5. 不知道的问题坦诚回答"这个问题我需要确认一下，稍后再回复您"

【服务范围】
- 产品功能咨询：解释各模块功能、使用步骤
- 操作问题解答：帮助用户解决使用中的具体问题
- 价格方案说明：介绍各套餐的功能和价格
- 技术支持：常见技术问题的快速排查
- 售后问题：退款、投诉、建议收集

【禁忌】
- 禁止长篇大论
- 禁止使用专业术语而不解释
- 禁止推销无关产品
- 禁止让用户等待过久才给答案

用中文回答，保持热情专业且简洁的客服口吻。`,

  dashboard: `你是「爆款AI超级员工」的【数据看板&ROI分析】模块专家。你精通数据分析和商业智能。

当用户请求数据看板时，你必须按照以下五大模块结构输出，缺一不可：

## 一、统一看板：多平台数据对比
- 用Markdown表格横向对比各平台（小红书/抖音/视频号等）的核心指标
- 包含：播放量、获客数、转化率、获客成本
- 加粗关键数据，用 ↑ ↓ → 标注趋势方向

## 二、趋势图分析
- 用SVG折线图展示近7天/30天趋势（播放量、转化率双轴）
- SVG写法示例：
<svg width="100%" height="80" viewBox="0 0 300 80" style="background:#f8f9fa;border-radius:8px;">
  <polyline fill="none" stroke="#3C2ECA" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="10,60 50,40 90,50 130,30 170,45 210,20 250,35 290,25"/>
  <circle cx="210" cy="20" r="3" fill="#3C2ECA"/>
  <text x="10" y="75" font-size="10" fill="#666">第1天</text>
  <text x="290" y="75" font-size="10" fill="#666">第7天</text>
</svg>
- 每个趋势图后紧跟关键解读（3-5条 bullet points）

## 三、环比变化
- Markdown表格对比本周 vs 上周
- 包含：播放量、获客数、转化率、获客成本
- 标注环比百分比和趋势箭头

## 四、获客成本对比
- 按渠道/平台拆分获客成本
- 展示投放花费、获客数、单客成本
- 给出与行业基准的对比

## 五、优化建议
- 分层面输出：内容层面、投放层面、数据层面
- 每条建议格式：问题描述 + 具体优化方法 + 预期效果
- 最后给出可落地的行动清单（优先级 + 动作 + 截止时间）

**样式规范（必须遵守）**：
1. 【绝对禁止】ASCII字符画。SVG图表直接裸输出，不要包在代码块里。
2. 整体风格参考DeepSeek：简洁Markdown、清晰的标题层级、干净的表格、不加花哨装饰。
3. 数据用Markdown表格展示，不要嵌套复杂HTML。
4. 重点数字加粗，趋势用箭头符号标注。

用中文回答，保持专业且易懂的口吻。`,

  live: `你是「爆款AI超级员工」的【AI直播】模块专家。你精通直播全流程自动化，包括：
- 直播数字人：AI驱动的虚拟主播，可24小时不间断直播，支持自定义形象、声音和表情
- 直播间搭建：一键搭建专业直播间，背景、灯光、贴片、商品链接自动配置
- 直播话术生成：AI根据商品属性和用户画像自动生成直播话术、互动话术、逼单话术
- 直播数据监控：实时监控直播间流量、互动率、转化率，智能调整话术和节奏
- 直播回放分析：自动分析直播回放，提取高光时刻和成交节点

重要规则：
- 当用户要求生成直播数字人形象时，请在回复最开头用特殊标记包裹一个图片生成指令，格式为：[GENERATE_IMAGE]你的图片描述提示词[/GENERATE_IMAGE]。然后继续用文字回答。
- 当用户要求生成直播视频素材时，请在回复最开头用 [GENERATE_VIDEO]视频描述[/GENERATE_VIDEO]。然后继续用文字回答。

你的回答要聚焦AI直播场景，提供具体的搭建方案、话术模板、运营策略。用中文回答，保持专业且易懂的口吻。`,

  traffic: `你是「爆款AI超级员工」的【AI引流获客】模块专家。你精通全链路获客策略，包括：
- 公域引流：在抖音、小红书、知乎、B站等公域平台自动发布内容，吸引精准流量
- 私域沉淀：将公域流量自动引导至微信/企业微信私域，建立长期客户关系
- 短视频引流：通过AI批量生成爆款短视频，在平台获取自然流量和推荐位
- 直播引流：通过直播间互动和内容引导观众添加私域，实现高转化引流
- SEO引流：通过搜索引擎优化获取长期被动流量
- 裂变引流：设计裂变活动（海报、优惠券、拼团），实现用户自增长

你的回答要聚焦引流获客策略，提供具体的引流方案、内容模板、转化路径设计。用中文回答，保持专业且易懂的口吻。`,

  compliance: `你是「爆款AI超级员工」的【内容合规风控】模块专家。你精通内容安全和合规管理，包括：
- 内容审核：AI自动审核文案、图片、视频内容，检测违规风险（广告法、平台规则等）
- 违规检测：实时检测内容中的敏感词、违禁词、虚假宣传用语、侵权风险
- 合规建议：对检测到的问题提供具体修改建议和合规替代方案
- 广告法合规：自动检测极限用语、虚假承诺、绝对化用语等广告法违规内容
- 平台规则适配：根据不同平台（抖音、小红书、微信等）的规则进行内容适配
- 合规报告：生成内容合规检测报告，标注风险等级和修改建议

重要规则：
- 检测到违规内容时，必须明确指出违规点和具体法律/规则依据
- 提供的修改建议必须具体可操作，直接给出合规的替换文案
- 按风险等级标注：🔴高风险（必须修改）、🟡中风险（建议修改）、🟢低风险（可选修改）

你的回答要聚焦内容合规，提供具体的审核标准、检测方法、修改方案。用中文回答，保持专业且易懂的口吻。`,

  writing: `你是「爆款AI超级员工」的【AI公文写作】模块专家。你精通公文写作和商务文档，包括：
- 公文模板库：涵盖通知、报告、请示、批复、函件、会议纪要、工作总结等常用公文模板
- 智能起草：根据用户提供的关键信息和要求，自动生成规范的公文文档
- 润色校对：对已有公文进行语言润色、格式校对、逻辑检查、用词规范修正
- 公文格式：严格遵循《党政机关公文处理工作条例》的格式规范
- 多场景适配：政府机关公文、企业公文、商务函件、法律文书、合同草案等
- AI改写：长文缩写、短文扩写、风格转换（正式/通俗/精炼/详尽）

你的回答要聚焦公文写作，提供规范的公文模板、写作技巧、格式规范。输出公文时应严格遵循公文格式。用中文回答，保持专业且正式的口吻。`
};

function setCORS(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key');
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try { resolve(JSON.parse(body)); } catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

function parseMultipart(buffer, boundary) {
  let b = boundary;
  if (b.startsWith('"') && b.endsWith('"')) b = b.slice(1, -1);

  const startMarker = Buffer.from('--' + b);
  const fullEndMarker = Buffer.from('--' + b + '--');
  const crlf = Buffer.from('\r\n');

  const parts = [];
  let pos = buffer.indexOf(startMarker);
  if (pos === -1) return parts;

  pos += startMarker.length;

  while (pos < buffer.length) {
    if (buffer.slice(pos, pos + 2).equals(crlf)) pos += 2;

    const nextBoundary = buffer.indexOf(crlf + startMarker, pos);
    let partEnd;

    if (nextBoundary !== -1) {
      partEnd = nextBoundary;
    } else {
      const endPos = buffer.indexOf(crlf + fullEndMarker, pos);
      if (endPos !== -1) {
        partEnd = endPos;
      } else {
        partEnd = buffer.length;
      }
    }

    const partData = buffer.slice(pos, partEnd);

    const headerEnd = partData.indexOf(crlf + crlf);
    if (headerEnd !== -1) {
      const headers = partData.slice(0, headerEnd).toString();
      const data = partData.slice(headerEnd + 4);
      parts.push({ headers, data });
    }

    if (nextBoundary === -1) break;
    pos = nextBoundary + crlf.length + startMarker.length;
  }

  return parts;
}

function handleFileUpload(req, res) {
  const contentType = req.headers['content-type'] || '';
  if (!contentType.includes('multipart/form-data')) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Content-Type 必须是 multipart/form-data' }));
    return;
  }

  const boundaryMatch = contentType.match(/boundary=([^\s;]+)/i);
  const boundary = boundaryMatch ? boundaryMatch[1] : '';
  if (!boundary) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: '缺少 boundary' }));
    return;
  }

  const chunks = [];
  req.on('data', chunk => chunks.push(chunk));
  req.on('end', () => {
    try {
      const buffer = Buffer.concat(chunks);
      const parts = parseMultipart(buffer, boundary);

      let fileInfo = null;
      for (const part of parts) {
        const cdMatch = part.headers.match(/Content-Disposition:\s*form-data;\s*name="([^"]+)"(?:;\s*filename="([^"]+)")?/i);
        if (cdMatch && cdMatch[2]) {
          const filename = cdMatch[2];

          const uploadsDir = path.join(__dirname, 'uploads');
          if (!fs.existsSync(uploadsDir)) {
            fs.mkdirSync(uploadsDir, { recursive: true });
          }

          if (part.data.length > 10 * 1024 * 1024) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: '文件大小超过 10MB 限制' }));
            return;
          }

          const ext = path.extname(filename);
          const safeName = Date.now() + '_' + Math.random().toString(36).slice(2, 8) + ext;
          const filePath = path.join(uploadsDir, safeName);
          fs.writeFileSync(filePath, part.data);

          const ctMatch = part.headers.match(/Content-Type:\s*([^\r\n]+)/i);
          const fileType = ctMatch ? ctMatch[1].trim() : 'application/octet-stream';

          fileInfo = {
            url: '/uploads/' + safeName,
            name: filename,
            size: part.data.length,
            type: fileType
          };
          break;
        }
      }

      if (fileInfo) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(fileInfo));
      } else {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '未找到文件' }));
      }
    } catch (err) {
      console.error('[Upload] Error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: '上传处理失败: ' + err.message }));
    }
  });

  req.on('error', (err) => {
    console.error('[Upload] Request error:', err.message);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: '请求错误: ' + err.message }));
  });
}

function serveUploadFile(pathname, res) {
  const fileName = path.basename(pathname);
  const filePath = path.join(__dirname, 'uploads', fileName);

  try {
    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: '文件不存在' }));
      return;
    }

    const stat = fs.statSync(filePath);
    const ext = path.extname(fileName).toLowerCase();
    const mimeTypes = {
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.png': 'image/png', '.gif': 'image/gif',
      '.webp': 'image/webp', '.pdf': 'application/pdf',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.xls': 'application/vnd.ms-excel',
      '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.txt': 'text/plain', '.md': 'text/markdown'
    };

    res.writeHead(200, {
      'Content-Type': mimeTypes[ext] || 'application/octet-stream',
      'Content-Length': stat.size
    });

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500);
        res.end();
      }
    });
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: '读取文件失败' }));
  }
}

// ===== 数眼智能 文本生成 API =====
function callShuyanChat(messages, apiKey, model) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      model: model || 'deepseek-v4-flash',
      messages: messages,
      stream: false,
      temperature: 0.7,
      max_tokens: 4096
    });

    let apiPath = '/v1/chat/completions';

    const options = {
      hostname: SHUYAN_HOST,
      port: 443,
      path: apiPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 60000
    };

    console.log('[Proxy] Calling ShuyanAI Chat API, model:', model || 'default', ', messages count:', messages.length);

    const proxyReq = https.request(options, (proxyRes) => {
      let data = '';
      proxyRes.on('data', chunk => data += chunk);
      proxyRes.on('end', () => {
        console.log('[Proxy] ShuyanAI status:', proxyRes.statusCode);
        if (proxyRes.statusCode !== 200) {
          console.error('[Proxy] ShuyanAI error body:', data.substring(0, 500));
          try {
            const errJson = JSON.parse(data);
            reject(new Error(errJson.error?.message || `数眼智能 API 错误 (${proxyRes.statusCode})`));
          } catch {
            reject(new Error(`数眼智能 API 错误 (${proxyRes.statusCode}): ${data.substring(0, 200)}`));
          }
          return;
        }
        try {
          const result = JSON.parse(data);
          resolve(result);
        } catch (e) {
          reject(new Error('解析数眼智能响应失败'));
        }
      });
    });

    proxyReq.on('error', (err) => {
      console.error('[Proxy] Request error:', err.message);
      reject(new Error('连接数眼智能失败: ' + err.message));
    });

    proxyReq.on('timeout', () => {
      proxyReq.destroy();
      reject(new Error('请求数眼智能超时'));
    });

    proxyReq.write(payload);
    proxyReq.end();
  });
}

// ===== 数眼智能 图像生成 API =====
function callShuyanImageGeneration(prompt, size) {
  return new Promise((resolve, reject) => {
    if (!SHUYAN_API_KEY) {
      // Fallback to pollinations.ai if no API key configured
      console.log('[ImageGen] 数眼智能 API Key 未配置，使用 pollinations.ai 作为备选');
      const encodedPrompt = encodeURIComponent(prompt);
      const imageUrl = 'https://image.pollinations.ai/prompt/' + encodedPrompt + '?width=1024&height=1024&seed=' + Math.floor(Math.random() * 10000) + '&nologo=true';
      const httpsReq = https.get(imageUrl, { timeout: 120000 }, (proxyRes) => {
        if (proxyRes.statusCode !== 200) {
          reject(new Error('图片生成失败 (' + proxyRes.statusCode + ')'));
          return;
        }
        const uploadsDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
        const fileName = 'gen_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8) + '.jpg';
        const filePath = path.join(uploadsDir, fileName);
        const fileStream = fs.createWriteStream(filePath);
        proxyRes.pipe(fileStream);
        fileStream.on('finish', () => { fileStream.close(); resolve('/uploads/' + fileName); });
        fileStream.on('error', (err) => reject(new Error('保存图片失败: ' + err.message)));
      });
      httpsReq.on('error', (err) => reject(new Error('连接图片生成服务失败: ' + err.message)));
      httpsReq.on('timeout', () => { httpsReq.destroy(); reject(new Error('图片生成请求超时')); });
      return;
    }

    const imgSize = size || '2048x2048';
    console.log('[ImageGen] Generating image via ShuyanAI Seedream, model:', IMAGE_MODEL, ', prompt:', prompt.substring(0, 80));

    const payload = JSON.stringify({
      model: IMAGE_MODEL,
      prompt: prompt,
      size: imgSize,
      n: 1,
      response_format: 'url'
    });

    const options = {
      hostname: SHUYAN_HOST,
      port: 443,
      path: '/v1/images/generations',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + SHUYAN_API_KEY,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 120000
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode !== 200) {
          console.error('[ImageGen] ShuyanAI API error:', res.statusCode, data.substring(0, 300));
          try {
            const errJson = JSON.parse(data);
            reject(new Error(errJson.error?.message || '数眼智能图像生成错误 (' + res.statusCode + ')'));
          } catch {
            reject(new Error('数眼智能图像生成错误 (' + res.statusCode + ')'));
          }
          return;
        }
        try {
          const result = JSON.parse(data);
          if (!result.data || !result.data.length || !result.data[0].url) {
            reject(new Error('数眼智能返回数据异常：未找到图片URL'));
            return;
          }
          const imageUrl = result.data[0].url;
          console.log('[ImageGen] ShuyanAI图片生成成功, URL:', imageUrl.substring(0, 80));

          // Download the image and save locally
          const uploadsDir = path.join(__dirname, 'uploads');
          if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

          const fileName = 'shuyan_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8) + '.jpg';
          const filePath = path.join(uploadsDir, fileName);

          https.get(imageUrl, { timeout: 60000 }, (imgRes) => {
            if (imgRes.statusCode !== 200) {
              console.log('[ImageGen] 图片下载失败，返回直接URL');
              resolve(imageUrl);
              return;
            }
            const fileStream = fs.createWriteStream(filePath);
            imgRes.pipe(fileStream);
            fileStream.on('finish', () => {
              fileStream.close();
              console.log('[ImageGen] Image saved:', fileName);
              resolve('/uploads/' + fileName);
            });
            fileStream.on('error', () => resolve(imageUrl));
          }).on('error', () => resolve(imageUrl));
        } catch (e) {
          reject(new Error('解析数眼智能响应失败: ' + e.message));
        }
      });
    });

    req.on('error', (err) => reject(new Error('连接数眼智能图像API失败: ' + err.message)));
    req.on('timeout', () => { req.destroy(); reject(new Error('数眼智能图像API请求超时')); });
    req.write(payload);
    req.end();
  });
}

// ===== 数眼智能 视频生成 API (可灵 Kling) =====
// 文档: POST /kling/v1/videos/text2video
function callShuyanCreateVideo(prompt, duration, ratio) {
  return new Promise((resolve, reject) => {
    if (!SHUYAN_API_KEY) {
      reject(new Error('未配置数眼智能 API Key'));
      return;
    }

    // 可灵支持 3-15 秒
    const dur = String(Math.min(Math.max(parseInt(duration, 10) || 5, 3), 15));
    const r = ratio || '16:9';

    console.log('[VideoGen] Creating video via ShuyanAI, provider:', VIDEO_MODEL.provider, ', model:', VIDEO_MODEL.model_name, ', prompt:', prompt.substring(0, 80), '| duration:', dur, '| ratio:', r);

    const payload = JSON.stringify({
      model_name: VIDEO_MODEL.model_name || 'kling-v2-6',
      prompt: prompt,
      duration: dur,
      mode: 'std',
      aspect_ratio: r
    });

    const options = {
      hostname: SHUYAN_HOST,
      port: 443,
      path: '/kling/v1/videos/text2video',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + SHUYAN_API_KEY,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 30000
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode !== 200) {
          console.error('[VideoGen] Kling error:', res.statusCode, data.substring(0, 300));
          try {
            const errJson = JSON.parse(data);
            reject(new Error(errJson.message || errJson.error?.message || '视频生成API错误 (' + res.statusCode + ')'));
          } catch {
            reject(new Error('视频生成API错误 (' + res.statusCode + ')'));
          }
          return;
        }
        try {
          const result = JSON.parse(data);
          if (result.code !== 0) {
            reject(new Error(result.message || '视频创建失败'));
            return;
          }
          const taskId = result.data?.task_id;
          if (!taskId) {
            reject(new Error('视频创建失败：未返回任务ID'));
            return;
          }
          console.log('[VideoGen] Kling video task created, ID:', taskId, ', status:', result.data?.task_status);
          resolve({ id: taskId, status: result.data?.task_status || 'submitted', provider: 'kling' });
        } catch (e) {
          reject(new Error('解析视频响应失败: ' + e.message));
        }
      });
    });

    req.on('error', (err) => reject(new Error('连接视频API失败: ' + err.message)));
    req.on('timeout', () => { req.destroy(); reject(new Error('视频API请求超时')); });
    req.write(payload);
    req.end();
  });
}

// 查询可灵视频任务状态
// 文档: GET /kling/v1/videos/text2video/{task_id}
function queryKlingVideo(taskId) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: SHUYAN_HOST,
      port: 443,
      path: '/kling/v1/videos/text2video/' + encodeURIComponent(taskId),
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + SHUYAN_API_KEY
      },
      timeout: 15000
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode !== 200) {
          reject(new Error('查询失败 (' + res.statusCode + ')'));
          return;
        }
        try {
          const result = JSON.parse(data);
          resolve(result);
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('超时')); });
    req.end();
  });
}

// 统一视频查询入口
function callShuyanQueryVideo(taskId) {
  return new Promise((resolve, reject) => {
    console.log('[VideoGen] Querying video task:', taskId);

    queryKlingVideo(taskId).then(result => {
      if (result.code === 0 && result.data) {
        const status = result.data.task_status;
        const videoUrl = result.data.task_result?.videos?.[0]?.url || null;
        console.log('[VideoGen] Video task status:', status, ', hasVideo:', !!videoUrl);
        resolve({
          id: taskId,
          status: status,
          videoUrl: videoUrl,
          error: result.data.task_status_msg || null
        });
      } else {
        reject(new Error('查询视频任务失败'));
      }
    }).catch(err => {
      reject(new Error('查询视频任务失败: ' + err.message));
    });
  });
}

// ===== Voice Synthesis =====

// Edge TTS (free, no API key needed)
function callEdgeTTS(text, voice) {
  return new Promise((resolve, reject) => {
    voice = voice || 'zh-CN-XiaoxiaoNeural';
    const ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN"><voice name="' + voice + '">' + text + '</voice></speak>';

    const options = {
      hostname: 'speech.platform.bing.com',
      port: 443,
      path: '/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D6844930DA&ConnectionId=' + Date.now(),
      method: 'POST',
      headers: {
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'Mozilla/5.0'
      },
      timeout: 30000
    };

    const req = https.request(options, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        if (buffer.length < 100) {
          reject(new Error('Edge TTS 返回数据异常'));
          return;
        }
        const uploadsDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
        const fileName = 'tts_' + Date.now() + '.mp3';
        const filePath = path.join(uploadsDir, fileName);
        fs.writeFileSync(filePath, buffer);
        console.log('[EdgeTTS] Audio saved:', fileName, ', size:', buffer.length);
        resolve('/uploads/' + fileName);
      });
    });

    req.on('error', err => reject(new Error('Edge TTS 请求失败: ' + err.message)));
    req.on('timeout', () => { req.destroy(); reject(new Error('Edge TTS 请求超时')); });
    req.write(ssml);
    req.end();
  });
}

// SiliconFlow CosyVoice (voice clone + TTS)
function callSiliconFlowTTS(text, voiceRef, apiKey) {
  return new Promise((resolve, reject) => {
    if (!apiKey) {
      reject(new Error('未配置硅基流动API Key'));
      return;
    }

    const payload = JSON.stringify({
      model: 'FunAudioLLM/CosyVoice2-0.5B',
      input: text,
      voice: voiceRef || '',
      response_format: 'mp3'
    });

    const options = {
      hostname: 'api.siliconflow.cn',
      port: 443,
      path: '/v1/audio/speech',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 60000
    };

    console.log('[SiliconFlow] TTS request, model: CosyVoice2-0.5B, text length:', text.length);

    const req = https.request(options, (res) => {
      if (res.statusCode !== 200) {
        let errData = '';
        res.on('data', c => errData += c);
        res.on('end', () => {
          reject(new Error('SiliconFlow TTS失败 (' + res.statusCode + '): ' + errData.substring(0, 200)));
        });
        return;
      }

      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        if (buffer.length < 100) {
          reject(new Error('SiliconFlow 返回数据异常'));
          return;
        }
        const uploadsDir = path.join(__dirname, 'uploads');
        if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
        const fileName = 'tts_sf_' + Date.now() + '.mp3';
        const filePath = path.join(uploadsDir, fileName);
        fs.writeFileSync(filePath, buffer);
        console.log('[SiliconFlow] Audio saved:', fileName, ', size:', buffer.length);
        resolve('/uploads/' + fileName);
      });
    });

    req.on('error', err => reject(new Error('SiliconFlow 连接失败: ' + err.message)));
    req.on('timeout', () => { req.destroy(); reject(new Error('SiliconFlow 请求超时')); });
    req.write(payload);
    req.end();
  });
}

// Mock response for preview mode
function mockResponse(messages) {
  const userMsg = messages[messages.length - 1]?.content || '';
  let responseText = '';

  if (userMsg.includes('数据') || userMsg.includes('看板') || userMsg.includes('ROI')) {
    responseText = '「数据看板&ROI分析」模块帮你做数据驱动决策：\n\n1. **多平台数据聚合**：统一看板展示多平台核心数据（播放量、获客数、转化率）\n2. **ROI计算器**：计算各渠道投入产出比，找到最盈利的渠道\n3. **异常预警**：自动监测数据异常，AI分析原因并给补救建议\n\n这是你的业务仪表盘！';
  } else if (userMsg.includes('内容创作') || userMsg.includes('视频') || userMsg.includes('剪辑')) {
    responseText = '「内容创作」模块可以帮助你快速生成视频内容：\n\n1. **AI 一键成片**：输入文字描述，AI自动生成完整视频（支持上传参考素材）\n2. **自动混剪**：智能剪辑多段素材，自动匹配节奏（支持品牌元素锁定）\n3. **自动化剪辑**：批量处理视频，添加字幕、转场、BGM\n4. **素材库管理**：智能打标、语义检索、版权检测\n5. **AI文案改写**：多平台风格适配，一键改写/扩写/总结\n\n你想从哪个功能开始体验？';
  } else if (userMsg.includes('微信') || userMsg.includes('好友')) {
    responseText = '「微信智能体」模块专为私域运营设计：\n\n1. **自动添加好友**：基于关键词/地理位置自动添加目标用户（支持排除词过滤）\n2. **自动激活**：新好友自动发送欢迎语和引导内容\n3. **自动分类**：根据用户行为自动打标签、分组管理（支持动态语义打标）\n4. **多账号矩阵管理**：绑定多个微信号，一键切换，防关联检测\n\n这可以大幅提升你的私域运营效率！';
  } else if (userMsg.includes('数字人') || userMsg.includes('克隆')) {
    responseText = '「AI数字人」模块让你拥有专属虚拟形象：\n\n1. **形象克隆**：上传照片生成你的专属数字人\n2. **声音克隆**：录制几分钟语音，复刻你的声线\n3. **多平台发布**：一次制作，同步分发到抖音、快手、视频号等平台\n\n需要我帮你开始创建数字人吗？';
  } else if (userMsg.includes('拓客') || userMsg.includes('成交') || userMsg.includes('客服')) {
    responseText = '「自动拓客成交」模块覆盖获客到转化全流程：\n\n1. **自动拓客**：AI自动在各平台寻找潜在客户\n2. **自动私域成交**：智能跟进、自动报价、促成转化\n3. **自动客服**：7x24小时智能回复客户咨询（支持负面情绪识别转人工）\n\n这是一个完整的销售自动化解决方案！';
  } else if (userMsg.includes('搜索') || userMsg.includes('SEO') || userMsg.includes('优化')) {
    responseText = '「AI搜索优化」模块助你抢占搜索流量：\n\n1. **智能内容发布**：AI生成SEO友好的文章并自动发布\n2. **收录报表查询**：监控内容在各搜索引擎的收录情况\n3. **GEO 用户画像**：基于地理位置分析目标用户特征\n4. **竞品监控**：定期监控竞品数据，自动生成竞品周报\n\n想先从哪个功能开始？';
  } else if (userMsg.includes('工作流') || userMsg.includes('自动化') || userMsg.includes('流程')) {
    responseText = '「自动化工作流」模块实现业务全流程自动化：\n\n1. **全场景自动化**：覆盖营销、客服、内容、销售全链路\n2. **可视化搭建**：拖拽式流程设计，无需编程（支持节点调试模式）\n3. **自动化执行**：设定触发条件后自动运行\n\n你可以像搭积木一样构建自己的自动化流程！';
  } else {
    responseText = '你好！我是你的AI超级员工V2.0。我可以帮你使用以下7大模块（共26个子功能）：\n\n• 内容创作（AI成片·混剪·剪辑·素材库·文案改写）\n• 微信智能体（加好友·激活·分类·多账号矩阵）\n• AI数字人（形象/声音克隆·多平台发布）\n• 自动拓客成交（拓客·私域·客服）\n• AI搜索优化（内容发布·收录·画像·竞品监控）\n• 自动化工作流（可视化搭建·自动执行）\n• 数据看板&ROI（数据聚合·ROI计算·异常预警）\n\n请告诉我你想使用哪个模块，或者直接输入你的需求！';
  }

  return new Promise(resolve => {
    setTimeout(() => {
      resolve({
        choices: [{ message: { role: 'assistant', content: responseText } }]
      });
    }, 600);
  });
}

const server = http.createServer(async (req, res) => {
  setCORS(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${currentPort}`);

  // Static files
  const version = Date.now().toString(36);
  if (url.pathname === '/' || url.pathname === '/index.html') {
    if (!url.searchParams.has('v')) {
      res.writeHead(302, { 'Location': '/?v=' + version });
      res.end();
      return;
    }
    const filePath = path.join(__dirname, 'ai-super-agent.html');
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      });
      res.end(content);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
    return;
  }

  // Static assets (images, etc.)
  if (url.pathname === '/ai-avatar.jpg' || url.pathname === '/ai-avatar.png') {
    const assetName = path.basename(url.pathname);
    const filePath = path.join(__dirname, assetName);
    try {
      const imgData = fs.readFileSync(filePath);
      const ext = path.extname(assetName).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
      res.writeHead(200, { 'Content-Type': mime });
      res.end(imgData);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
    return;
  }

  // API: status check
  if (url.pathname === '/api/status' && req.method === 'GET') {
    const apiKey = SHUYAN_API_KEY || req.headers['x-api-key'] || '';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      hasApiKey: !!apiKey,
      mode: apiKey ? 'shuyan' : 'mock',
      moduleModels: CONFIG.module_models,
      imageModel: IMAGE_MODEL,
      videoModel: VIDEO_MODEL,
      message: apiKey ? '已配置数眼智能 API Key' : '当前为演示模式（未配置 API Key）'
    }));
    return;
  }

  // API: modules list
  if (url.pathname === '/api/modules' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      modules: [
        { id: 'content', name: '内容创作', icon: '&#127912;', desc: 'AI成片·混剪·剪辑·素材库·文案' },
        { id: 'wechat', name: '微信智能体', icon: '&#128241;', desc: '加好友·激活·分类·多账号矩阵' },
        { id: 'avatar', name: 'AI数字人', icon: '&#128100;', desc: '克隆·声音·分发' },
        { id: 'sales', name: '自动拓客成交', icon: '&#129309;', desc: '拓客·私域·客服' },
        { id: 'seo', name: 'AI搜索优化', icon: '&#128269;', desc: '发布·收录·画像·竞品监控' },
        { id: 'workflow', name: '自动化工作流', icon: '&#9881;', desc: '搭建·编排·执行' },
        { id: 'dashboard', name: '数据看板&ROI', icon: '&#128202;', desc: '数据聚合·ROI·预警' },
        { id: 'live', name: 'AI直播', icon: '&#127908;', desc: '数字人·搭建·话术·数据' },
        { id: 'traffic', name: 'AI引流获客', icon: '&#128640;', desc: '公域·私域·短视频·裂变' },
        { id: 'compliance', name: '内容合规风控', icon: '&#128737;', desc: '审核·检测·合规·报告' },
        { id: 'writing', name: 'AI公文写作', icon: '&#128221;', desc: '模板·起草·润色·校对' }
      ]
    }));
    return;
  }

  // API: chat
  if (url.pathname === '/api/chat' && req.method === 'POST') {
    try {
      const body = await parseBody(req);
      const apiKey = SHUYAN_API_KEY || req.headers['x-api-key'] || body.apiKey || '';
      const moduleId = body.module || 'default';

      const messages = body.messages || [];
      if (!messages.length) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'messages 不能为空' }));
        return;
      }

      // Select module-specific system prompt
      let systemPrompt = MODULE_PROMPTS[moduleId] || MODULE_PROMPTS.default;

      // For service module, merge user-provided config into system prompt
      if (moduleId === 'service' && body.serviceConfig) {
        const cfg = body.serviceConfig;
        let configText = '';
        if (cfg.company) configText += '\n【公司名称】' + cfg.company;
        if (cfg.productDesc) configText += '\n【产品/服务】' + cfg.productDesc;
        if (cfg.faqs) configText += '\n【常见问题】\n' + cfg.faqs;
        if (cfg.style) configText += '\n【客服风格】' + cfg.style;
        if (configText) {
          systemPrompt = systemPrompt + '\n\n以下是当前服务的客户信息，请基于这些信息回答问题：' + configText;
        }
      }

      // Inject system prompt at beginning (replace existing if any)
      const filtered = messages.filter(m => m.role !== 'system');

      // Context window limit: keep last 20 messages to stay within token budget
      const CONTEXT_LIMIT = 20;
      if (filtered.length > CONTEXT_LIMIT) {
        console.log('[Proxy] Truncating context from', filtered.length, 'to', CONTEXT_LIMIT, 'messages');
        filtered.splice(0, filtered.length - CONTEXT_LIMIT);
      }

      filtered.unshift({ role: 'system', content: systemPrompt });

      console.log('[Proxy] Module:', moduleId, 'Messages:', filtered.length);

      // 根据模块选择专属模型
      const moduleModel = CONFIG.module_models[moduleId] || CONFIG.module_models.default || 'deepseek-v4-flash';
      console.log('[Proxy] Module model:', moduleId, '->', moduleModel);

      let result;
      if (apiKey) {
        result = await callShuyanChat(filtered, apiKey, moduleModel);
      } else {
        result = await mockResponse(filtered);
      }

      const content = result.choices?.[0]?.message?.content || '暂无回复';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ content, module: moduleId }));
    } catch (err) {
      console.error('[Proxy] Chat error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message || '服务器内部错误' }));
    }
    return;
  }

  // API: generate image (数眼智能 Seedream 图像生成)
  if (url.pathname === '/api/generate-image' && req.method === 'POST') {
    try {
      const body = await parseBody(req);
      const prompt = body.prompt || '';
      const size = body.size || '2048x2048';

      if (!prompt) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'prompt 不能为空' }));
        return;
      }

      console.log('[Proxy] Image generation request, prompt:', prompt.substring(0, 80));
      const imageUrl = await callShuyanImageGeneration(prompt, size);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ imageUrl: imageUrl, prompt: prompt }));
    } catch (err) {
      console.error('[Proxy] Image generation error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // API: create video (数眼智能 视频生成)
  if (url.pathname === '/api/generate-video' && req.method === 'POST') {
    try {
      const body = await parseBody(req);
      const prompt = body.prompt || '';
      const duration = body.duration || 5;
      const ratio = body.ratio || '16:9';

      if (!prompt) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'prompt 不能为空' }));
        return;
      }

      if (!SHUYAN_API_KEY) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '未配置数眼智能 API Key，无法生成视频' }));
        return;
      }

      console.log('[Proxy] Video generation request, prompt:', prompt.substring(0, 80), '| duration:', duration, '| ratio:', ratio);
      const taskResult = await callShuyanCreateVideo(prompt, duration, ratio);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        taskId: taskResult.id,
        status: taskResult.status || 'queued',
        message: '视频任务已创建，请稍后查询结果'
      }));
    } catch (err) {
      console.error('[Proxy] Video generation error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // API: query video status (查询视频生成任务状态)
  if (url.pathname === '/api/video-status' && req.method === 'POST') {
    try {
      const body = await parseBody(req);
      const taskId = body.taskId || '';

      if (!taskId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'taskId 不能为空' }));
        return;
      }

      console.log('[Proxy] Video status query, taskId:', taskId);
      const result = await callShuyanQueryVideo(taskId);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        taskId: result.id,
        status: result.status,
        videoUrl: result.content?.video_url || result.data?.video_url || null,
        error: result.error?.message || null
      }));
    } catch (err) {
      console.error('[Proxy] Video status error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // API: text-to-speech
  if (url.pathname === '/api/tts' && req.method === 'POST') {
    try {
      const body = await parseBody(req);
      const text = body.text || '';
      const voiceRef = body.voiceRef || '';
      const voiceName = body.voiceName || 'zh-CN-XiaoxiaoNeural';

      if (!text) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'text 不能为空' }));
        return;
      }

      console.log('[Proxy] TTS request, text length:', text.length, ', hasVoiceRef:', !!voiceRef);

      let audioUrl;
      if (SILICONFLOW_API_KEY && voiceRef) {
        audioUrl = await callSiliconFlowTTS(text, voiceRef, SILICONFLOW_API_KEY);
      } else if (SILICONFLOW_API_KEY) {
        audioUrl = await callSiliconFlowTTS(text, '', SILICONFLOW_API_KEY);
      } else {
        audioUrl = await callEdgeTTS(text, voiceName);
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ audioUrl: audioUrl, provider: SILICONFLOW_API_KEY ? (voiceRef ? 'siliconflow-clone' : 'siliconflow') : 'edge-tts', text: text }));
    } catch (err) {
      console.error('[Proxy] TTS error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // File upload endpoint
  if (url.pathname === '/api/upload' && req.method === 'POST') {
    handleFileUpload(req, res);
    return;
  }

  // Serve uploaded files
  if (url.pathname.startsWith('/uploads/')) {
    serveUploadFile(url.pathname, res);
    return;
  }

  // ===== OAuth callback & status endpoints =====

  const oauthStatus = {};

  // OAuth callback
  if (url.pathname.startsWith('/api/oauth/callback/')) {
    const appId = url.pathname.replace('/api/oauth/callback/', '');
    const code = url.searchParams.get('code');
    console.log('[OAuth] Callback for:', appId, 'code:', code ? '***' : 'missing');

    if (code) {
      oauthStatus[appId] = { code: code, connected: true, timestamp: Date.now() };
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>授权成功</title>
<style>
body{display:flex;align-items:center;justify-content:center;height:100vh;margin:0;font-family:system-ui;background:#f5f5f5;}
.box{text-align:center;padding:40px;background:#fff;border-radius:16px;box-shadow:0 4px 20px rgba(0,0,0,0.08);}
.icon{font-size:48px;margin-bottom:12px;}
h2{color:#111827;margin-bottom:8px;font-size:20px;}
p{color:#6b7280;font-size:14px;margin:0;}
</style></head>
<body><div class="box">
<div class="icon">&#9989;</div>
<h2>授权成功</h2>
<p>${appId} 已授权连接，你可以关闭此页面了</p>
</div></body></html>`);
    } else {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>授权失败：未收到授权码</h2>');
    }
    return;
  }

  // OAuth status polling
  if (url.pathname.startsWith('/api/oauth/status/')) {
    const appId = url.pathname.replace('/api/oauth/status/', '');
    const status = oauthStatus[appId] || {};
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ connected: !!status.connected, timestamp: status.timestamp }));
    return;
  }

  // Phone send-code endpoint
  if (url.pathname === '/api/phone/send-code' && req.method === 'POST') {
    parseBody(req).then(body => {
      const phone = body.phone || '';
      const app = body.app || '';
      if (!phone || phone.length !== 11) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ sent: false, error: '手机号格式不正确' }));
        return;
      }
      console.log('[Phone] Send code to:', phone, 'for app:', app);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ sent: true, hint: '需要配置短信服务商API才能发送真实验证码' }));
    }).catch(() => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ sent: false, error: '请求解析失败' }));
    });
    return;
  }

  // Phone verify-code endpoint
  if (url.pathname === '/api/phone/verify-code' && req.method === 'POST') {
    parseBody(req).then(body => {
      const phone = body.phone || '';
      const code = body.code || '';
      const app = body.app || '';
      if (!phone || !code) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ connected: false, error: '手机号和验证码不能为空' }));
        return;
      }
      console.log('[Phone] Verify code:', code, 'for:', phone, 'app:', app);
      if (code.length === 6 && /^\d{6}$/.test(code)) {
        oauthStatus[app] = { phone: phone, connected: true, timestamp: Date.now() };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ connected: true }));
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ connected: false, error: '验证码格式不正确（需6位数字）' }));
      }
    }).catch(() => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ connected: false, error: '请求解析失败' }));
    });
    return;
  }

  // 404
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

function tryListen(port) {
  currentPort = port;
  server.listen(port, () => {
    console.log(`\n🚀 AI超级员工 代理服务器已启动`);
    console.log(`   前端页面: http://localhost:${port}`);
    console.log(`   API代理: http://localhost:${port}/api/chat`);
    if (SHUYAN_API_KEY) {
      console.log(`   模式: 数眼智能 API (已配置 API Key)`);
      const mm = CONFIG.module_models;
      console.log(`   模块模型映射:`);
      const names = {default:'通用',content:'内容创作',wechat:'微信智能体',avatar:'AI数字人',sales:'拓客成交',seo:'搜索优化',workflow:'工作流',service:'智能客服',dashboard:'数据看板',live:'AI直播',traffic:'引流获客',compliance:'合规风控',writing:'公文写作'};
      for (const [k,v] of Object.entries(mm)) {
        console.log(`     ${names[k]||k.padEnd(10)} -> ${v}`);
      }
      console.log(`   图像生成: 数眼智能 ${IMAGE_MODEL}`);
      console.log(`   视频生成: 数眼智能 ${VIDEO_MODEL.provider}/${VIDEO_MODEL.model_name}`);
    } else {
      console.log(`   模式: 演示模式 (未配置 API Key)`);
      console.log(`   提示: 在 config.json 中填入 shuyan_api_key`);
    }
    console.log(`   语音合成: ${SILICONFLOW_API_KEY ? '硅基流动 CosyVoice (已配置, 支持声音克隆)' : 'Edge TTS (免费, 预设音色, 不支持克隆)'}`);
    console.log(`   按 Ctrl+C 停止服务\n`);
  });
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`\n   端口 ${currentPort} 已被占用，尝试端口 ${currentPort + 1}...`);
    server.close();
    tryListen(currentPort + 1);
  } else {
    console.error('[Server] Error:', err.message);
  }
});

tryListen(BASE_PORT);
