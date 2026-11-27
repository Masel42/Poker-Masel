"""Build an offline, self-contained Poker Masel HTML file from src/*."""
from pathlib import Path
root=Path(__file__).resolve().parent
html=(root/'src/page.html').read_text(encoding='utf-8')
html=html.replace('<!-- INLINE_STYLES -->','<style>\n'+(root/'src/style.css').read_text(encoding='utf-8')+'\n</style>')
html=html.replace('<!-- INLINE_SCRIPTS -->','<script>\n'+(root/'src/core.js').read_text(encoding='utf-8')+'\n'+(root/'src/app.js').read_text(encoding='utf-8')+'\n</script>')
html=html.replace('<!-- INLINE_WORKER -->','<script id="pokerWorkerSource" type="text/plain">\n'+(root/'src/core.js').read_text(encoding='utf-8')+'\n'+(root/'src/worker.js').read_text(encoding='utf-8')+'\n</script>')
(root/'index.html').write_text(html,encoding='utf-8')
print('Built:',root/'index.html')
