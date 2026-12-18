export function errorMessage(error: unknown, action = '操作'): string {
  const name = error instanceof Error ? error.name : '';
  const text = error instanceof Error ? error.message : String(error ?? '');
  if (name === 'QuotaExceededError' || /quota|storage.*full/i.test(text))
    return '浏览器存储空间不足。请先导出工程文件，再清理不需要的本地工程后重试。';
  if (name === 'SecurityError' || /storage.*(denied|disabled)|access.*denied/i.test(text))
    return '浏览器禁止本地存储。当前修改仍在工作区，请导出工程文件，或允许此站点使用存储后重试。';
  if (name === 'AbortError') return '已取消操作。';
  if (/failed to fetch|networkerror|network|fetch dynamically imported/i.test(text))
    return `${action}失败：资源加载中断。请检查网络连接后重试。`;
  if (/webgl|context.*lost/i.test(text)) return '3D 显示暂不可用。请关闭其他占用显卡的页面后重试，或检查浏览器的硬件加速设置。';
  if (/parser error|syntaxerror|syntax error|unexpected token|expected.*[;,)}]/i.test(text)) {
    // Preview compilation adds a wrapper, so its generated line numbers are kept in details.
    const line = action === '预览编译' ? undefined : text.match(/(?:line\s*|行\s*)(\d+)/i)?.[1];
    return `${action}失败：${line ? `第 ${line} 行附近存在` : '存在'}语法错误。请检查括号、引号和分号后重试。`;
  }
  if (/top level object is empty|no.*(geometry|solid)|没有生成实体/i.test(text))
    return '未生成可用实体。请确认至少有一个实心对象，且挖孔没有减去全部实体。';
  if (/[\u3400-\u9fff]/.test(text)) return text;
  return `${action}失败。请检查输入或文件内容后重试。`;
}
