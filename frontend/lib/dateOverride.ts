import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

interface AppConfig {
  current_date?: string;
}

/**
 * Returns an inline JS script string that patches the global `Date` constructor
 * to return a frozen date from app.config. Meant to be injected via
 * <script dangerouslySetInnerHTML> in <head> so it runs before hydration.
 *
 * Priority: RL_ENV_CURRENT_DATE env var > app.config current_date > real system time.
 * Returns empty string when current_date is unset — no patch applied.
 * This is a server-only utility (uses fs.readFileSync).
 */
export function getDateOverrideScript(): string {
  try {
    // Priority: RL_ENV_CURRENT_DATE env var > app.config current_date
    const envDate = process.env.RL_ENV_CURRENT_DATE || process.env.CURRENT_DATE;

    let currentDate: string | undefined = envDate;
    if (!currentDate) {
      // app.config is at repo root. cwd may be frontend/ or repo root.
      const fromFrontend = join(process.cwd(), '..', 'app.config');
      const fromRoot = join(process.cwd(), 'app.config');
      const configPath = existsSync(fromFrontend) ? fromFrontend : fromRoot;
      const raw = readFileSync(configPath, 'utf-8');
      const config: AppConfig = JSON.parse(raw);
      currentDate = config.current_date;
    }

    if (!currentDate) return '';

    return `(function(){
  var _O=Date;
  var _t=new _O("${currentDate}").getTime();
  if(isNaN(_t))return;
  function D(){
    var a=arguments;
    if(!(this instanceof D))return new _O(_t).toString();
    var r;
    if(a.length===0){r=new _O(_t)}
    else if(a.length===1){r=new _O(a[0])}
    else if(a.length===2){r=new _O(a[0],a[1])}
    else if(a.length===3){r=new _O(a[0],a[1],a[2])}
    else if(a.length===4){r=new _O(a[0],a[1],a[2],a[3])}
    else if(a.length===5){r=new _O(a[0],a[1],a[2],a[3],a[4])}
    else if(a.length===6){r=new _O(a[0],a[1],a[2],a[3],a[4],a[5])}
    else{r=new _O(a[0],a[1],a[2],a[3],a[4],a[5],a[6])}
    return r;
  }
  D.prototype=_O.prototype;
  D.now=function(){return _t;};
  D.parse=_O.parse;
  D.UTC=_O.UTC;
  D.prototype.constructor=D;
  window.Date=D;
})();`;
  } catch {
    return '';
  }
}
