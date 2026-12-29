using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

// Exercise the real human-facing controls and reopen the room in a second process.
internal static class GameSmoke
{
    static async Task Until(CoreWebView2 core, string name, string expression)
    {
        for (int i = 0; i < 160; i++)
        {
            var result = await core.ExecuteScriptAsync("Boolean((()=>{" + expression + "})())");
            if (result == "true")
            {
                Console.WriteLine("PASS " + name);
                return;
            }
            await Task.Delay(100);
        }
        throw new TimeoutException("Game failed at " + name + " " +
            await core.ExecuteScriptAsync("document.body.innerText.slice(0,300)"));
    }

    static Task Click(CoreWebView2 core, string text)
    {
        return Until(core, text, "const el = Array.from(document.querySelectorAll('button:not(:disabled)'))" +
            ".find(b => b.offsetWidth && (b.innerText.includes('" + text +
            "') || b.ariaLabel === '" + text + "')); if (!el) return false; el.click(); return true;");
    }

    static async Task Picture(CoreWebView2 core, string name)
    {
        var folder = Environment.GetEnvironmentVariable("NOMAD_SMOKE_EVIDENCE");
        if (string.IsNullOrEmpty(folder)) return;
        using (var output = File.Open(Path.Combine(folder, name + ".png"), FileMode.CreateNew))
            await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, output);
    }

    internal static async Task Play(CoreWebView2 core, string profile)
    {
        string ticket = Path.Combine(profile, "test-room.txt");
        if (!File.Exists(ticket)) await Picture(core, "client");
        await core.ExecuteScriptAsync("document.querySelector('.client-local').click()");
        await Until(core, "local lobby", "document.querySelector('.fullscreen-welcome button:not(.primary-button)')?.click();return location.pathname === '/local/' && document.querySelector('.departure-stage:not(.is-arriving)') && !document.querySelector('.entry-bootstrap')");
        await Until(core, "permit", "if (document.querySelector('.home-lobby:not([inert]) #nickname')?.offsetWidth) return true;" +
            "document.querySelector('[aria-label=开始拓荒]')?.click(); return false;");
        if (File.Exists(ticket))
        {
            var path = File.ReadAllText(ticket);
            if (!Regex.IsMatch(path, @"^/local/room/[A-Z0-9]{6}$")) throw new Exception("Invalid test path");
            await Until(core, "rejoin from saved games", "const el=Array.from(document.querySelectorAll('.my-games li button')).find(b => b.textContent.includes('" +
                path.Substring(path.Length - 6) + "'));if(!el||el.disabled)return false;el.click();return true;");
            await Until(core, "restored running table with saved seat", "return document.querySelector('.game-layout')");
            await Task.Delay(600);
            await Picture(core, "restored");
            return;
        }

        await Until(core, "nickname", @"const el=document.querySelector('#nickname');
            if (!el || document.querySelector('.is-changing')) return false;
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'试运行');
            el.dispatchEvent(new Event('input',{bubbles:true})); return true;");
        await Click(core, "创建新房间");
        await Until(core, "add seat", "const el=document.querySelector('.assembly-open-seat');if(!el)return false;el.click();return true;");
        await Click(core, "人机同行");
        await Click(core, "添加人机");
        await Until(core, "two occupied seats", "return document.querySelectorAll('.assembly-seat.occupied').length===2;");
        await core.ExecuteScriptAsync("document.querySelector('dialog[open] [aria-label=关闭弹窗]').click()");
        await Until(core, "invitation closed", "return !document.querySelector('.invitation-bots');");
        await Click(core, "准备出发");
        await Click(core, "开始拓荒");
        await Until(core, "live game", "return document.querySelector('.game-layout')");
        await Task.Delay(900);
        await Picture(core, "playing");
        File.WriteAllText(ticket, (await core.ExecuteScriptAsync("location.pathname")).Trim('"'));
    }
}
