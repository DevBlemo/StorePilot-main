const { createRequire } = require('module');
const req = createRequire('/Users/aboagyehenry/Code/StorePilot/package.json');
const React = req('react'); const { renderToStaticMarkup: r } = req('react-dom/server'); const L = req('lucide-react');
const names = ['ArrowLeft','TrendingUp','Wifi','WifiOff','CloudUpload','UserCog','ChevronDown','Search','ShoppingCart','User','Minus','Plus','Trash2','Pencil','Banknote','Smartphone','CreditCard','Building2','Wallet','CheckCircle2','Send','Loader2','RefreshCw','ArrowRight'];
const out = {}; for (const n of names) out[n] = r(React.createElement(L[n]));
require('fs').writeFileSync(__dirname + '/icons.js', 'window.ICONS=' + JSON.stringify(out));
console.log(Object.keys(out).length, 'icons');
