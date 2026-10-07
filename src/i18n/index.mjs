import zhCN from './zh-CN.mjs';
import enUS from './en-US.mjs';

/**
 * 语言检测与字典加载
 * @param {string} [langFlag] - 命令行传入的 --lang 参数 (zh / en)
 * @returns {{ t: Object, lang: string }}
 */
export function getI18n(langFlag = null) {
  let lang = 'en';

  if (langFlag) {
    const l = langFlag.toLowerCase();
    if (l.startsWith('zh')) lang = 'zh';
    else if (l.startsWith('en')) lang = 'en';
  } else {
    // 探测系统环境语言
    const envLang = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '';
    if (envLang.toLowerCase().includes('zh') || envLang.toLowerCase().includes('chinese')) {
      lang = 'zh';
    } else {
      try {
        const locale = Intl.DateTimeFormat().resolvedOptions().locale;
        if (locale.toLowerCase().startsWith('zh')) {
          lang = 'zh';
        }
      } catch {}
    }
  }

  const t = lang === 'zh' ? zhCN : enUS;
  return { t, lang };
}
