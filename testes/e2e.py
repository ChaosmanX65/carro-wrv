"""Teste de ponta a ponta: o app num Chromium com tela de celular, dados de teste e ELM327 simulado.

Rodar: python3 testes/e2e.py [pasta-para-fotos]
      (CHROMIUM=/caminho/do/chrome se o Playwright não achar o navegador dele)
Sobe um servidor local numa porta livre (localhost conta como https para o Chrome: service worker e Bluetooth).
"""
import functools
import os
import http.server
import json
import pathlib
import re
import sys
import threading

from playwright.sync_api import expect, sync_playwright

RAIZ = pathlib.Path(__file__).resolve().parent.parent
FOTOS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None


class Servidor(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".webmanifest": "application/manifest+json"}

    def log_message(self, *args):
        pass


def subir_servidor():
    """Servidor local numa porta livre; devolve o endereço do app."""
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Servidor, directory=str(RAIZ)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://localhost:{httpd.server_address[1]}/"


def main():
    URL = subir_servidor()
    with sync_playwright() as p:
        navegador = p.chromium.launch(executable_path=os.environ.get("CHROMIUM"))   # CHROMIUM=… usa outro binário
        contexto = navegador.new_context(**{**p.devices["Pixel 7"], "device_scale_factor": 1}, locale="pt-BR", accept_downloads=True)
        contexto.grant_permissions(["notifications"], origin=URL.rstrip("/"))
        pagina = contexto.new_page()
        erros_console, erros_pagina = [], []
        pagina.on("console", lambda m: erros_console.append(m.text) if m.type == "error" else None)
        pagina.on("pageerror", lambda e: erros_pagina.append(str(e)))
        pagina.on("dialog", lambda d: d.accept())
        pagina.clock.set_fixed_time("2026-12-15T10:00:00")
        pagina.add_init_script(path=str(RAIZ / "testes" / "elm-simulado.js"))

        def foto(nome):
            if FOTOS:
                pagina.screenshot(path=str(FOTOS / f"{nome}.png"), full_page=True)

        def tela(nome):
            pagina.locator(f'.abas button[data-tela="{nome}"]').click()
            # Nada pode passar da largura da tela (o Chrome do celular afastaria o zoom).
            largura = pagina.evaluate("[document.documentElement.scrollWidth, innerWidth, screen.width]")
            assert max(largura[:2]) <= largura[2], f"tela {nome} mais larga que o celular: {largura}"

        aviso = pagina.locator("#aviso")

        # ------------------------------------------------ abre, instala o service worker, manifest ok
        pagina.goto(URL)
        expect(pagina.locator("#titulo")).to_have_text("Painel")
        pagina.wait_for_function("navigator.serviceWorker.controller !== null")
        cdp = contexto.new_cdp_session(pagina)
        manifest = cdp.send("Page.getAppManifest")
        assert manifest["errors"] == [], manifest["errors"]
        # "in-incognito" vem do navegador de teste (contexto anônimo), não do app.
        instalavel = [e for e in cdp.send("Page.getInstallabilityErrors")["installabilityErrors"] if e["errorId"] != "in-incognito"]
        assert instalavel == [], instalavel
        print("ok  service worker ativo, manifest sem erro, app instalável")

        # ------------------------------------------------ abastecimentos
        tela("abastecer")
        form = pagina.locator("#form-abast")
        km = form.locator("[name=km]")

        def abastecer(data, km_, litros, combustivel, cheio=True, preco=None, total=None):
            form.locator("[name=data]").fill(data)
            km.fill(km_)
            form.locator("[name=litros]").fill(litros)
            if preco:
                form.locator("[name=precoLitro]").fill(preco)
            if total:
                form.locator("[name=total]").fill(total)
            form.locator(f'label:has(input[value="{combustivel}"])').click()
            form.locator(f'label:has(input[value="{"cheio" if cheio else "parcial"}"])').click()
            form.locator("button[type=submit]").click()
            expect(km).to_have_value("")
            return aviso.inner_text()

        abastecer("2026-10-01", "10.000", "38", "etanol", preco="4,00")
        assert "9,0 km/l" in abastecer("2026-10-10", "10342", "38", "etanol", preco="4,00")
        abastecer("2026-10-20", "10702", "40", "gasolina", preco="6,00")
        # Pelo total: o preço por litro aparece calculado.
        form.locator("[name=litros]").fill("40")
        form.locator("[name=total]").fill("240,00")
        expect(form.locator("[name=precoLitro]")).to_have_value("6,000")
        form.locator("[name=litros]").fill("")
        form.locator("[name=total]").fill("")
        assert "13,0 km/l" in abastecer("2026-10-30", "11222", "40", "gasolina", total="240")
        abastecer("2026-11-08", "11480", "20", "gasolina", cheio=False, preco="6")
        assert "13,0 km/l" in abastecer("2026-11-15", "11742", "20", "etanol", preco="4,20")
        expect(pagina.locator("#lista-abast li button.item")).to_have_count(6)
        print("ok  6 abastecimentos; km/l por trecho no aviso (9,0 · 13,0 · 13,0)")

        # Validação: falha cedo com mensagem clara.
        form.locator("[name=data]").fill("2026-12-01")
        km.fill("11000")
        form.locator("[name=litros]").fill("30")
        form.locator("[name=precoLitro]").fill("4,10")
        form.locator("button[type=submit]").click()
        expect(pagina.locator("#form-abast-erro")).to_contain_text("precisa ser maior que o do abastecimento de 15/11/2026")
        form.locator("[name=litros]").fill("0")
        km.fill("12000")
        form.locator("button[type=submit]").click()
        expect(pagina.locator("#form-abast-erro")).to_contain_text("Litros: precisa ser maior que zero")
        print("ok  km decrescente e litros zero recusados com mensagem")

        # Edição: o parcial de 08/11 passa a ter total de R$ 121,00.
        pagina.locator("#lista-abast li button.item").nth(1).click()
        expect(pagina.locator("#form-abast-titulo")).to_have_text("Editar abastecimento de 08/11/2026")
        form.locator("[name=total]").fill("121,00")
        expect(form.locator("[name=precoLitro]")).to_have_value("6,050")
        form.locator("button[type=submit]").click()
        expect(km).to_have_value("")
        expect(pagina.locator("#lista-abast")).to_contain_text("R$ 121,00")
        expect(pagina.locator("#lista-abast li button.item")).to_have_count(6)
        print("ok  edição recalcula o preço e grava")
        foto("abastecer")

        # ------------------------------------------------ painel: comparador, resumo e gráficos
        tela("painel")
        expect(pagina.locator("#cmp-etanol")).to_have_value("4,2")
        expect(pagina.locator("#cmp-gasolina")).to_have_value("6,05")
        pagina.locator("#cmp-etanol").fill("3,90")
        pagina.locator("#cmp-gasolina").fill("6,00")
        expect(pagina.locator("#cmp-resultado .veredito")).to_have_text("Compensa etanol: 6,1% mais barato por km.")
        expect(pagina.locator("#cmp-resultado")).to_contain_text("rende 69% da gasolina")
        expect(pagina.locator("#cmp-resultado")).to_contain_text("compensa até R$ 4,15 o litro")
        resumo = pagina.locator("#resumo").inner_text()
        assert "1.742 km" in resumo and "11,0 km/l" in resumo, resumo
        expect(pagina.locator("#grafico-consumo circle.ponto")).to_have_count(4)
        pagina.locator('#grafico-consumo circle.alvo[data-i="1"]').click(force=True)
        expect(pagina.locator("#grafico-consumo-info")).to_contain_text("360 km com 40,00 L = 9,0 km/l")
        expect(pagina.locator("#grafico-meses .mes")).to_have_count(3)
        print("ok  comparador (etanol 6,1% mais barato, limite R$ 4,15), resumo e gráficos")
        foto("painel")

        # ------------------------------------------------ lembretes e serviços
        tela("manutencao")
        dlg_l = pagina.locator("#dlg-lembrete")
        pagina.locator("#novo-lembrete").click()
        expect(dlg_l.locator("[name=kmAlvo]")).to_have_value("20000")
        dlg_l.locator("[name=kmAlvo]").fill("12000")
        dlg_l.locator("button[type=submit]").click()
        expect(dlg_l).to_be_hidden()
        pagina.locator("#novo-lembrete").click()
        dlg_l.locator("[name=tipo]").select_option("ipva")
        expect(dlg_l.locator("[name=titulo]")).to_have_value("IPVA")
        expect(dlg_l.locator("[name=kmAlvo]")).to_be_hidden()
        dlg_l.locator("button[type=submit]").click()
        expect(dlg_l.locator("#form-lembrete-erro")).to_have_text("Informe a data de vencimento.")
        dlg_l.locator("[name=dataAlvo]").fill("2026-12-25")
        dlg_l.locator("button[type=submit]").click()
        expect(dlg_l).to_be_hidden()
        expect(pagina.locator("#lista-lembretes .selo.breve")).to_have_count(2)
        print("ok  lembretes: revisão por km e IPVA por data, os dois 'em breve'")

        # Avisos em segundo plano: dispara a sincronização periódica e confere as notificações.
        registros = []
        cdp.on("ServiceWorker.workerRegistrationUpdated", lambda e: registros.extend(e["registrations"]))
        cdp.send("ServiceWorker.enable")
        pagina.wait_for_timeout(300)
        cdp.send("ServiceWorker.dispatchPeriodicSyncEvent", {"origin": URL.rstrip("/"), "registrationId": registros[0]["registrationId"], "tag": "lembretes"})
        for _ in range(50):
            titulos = pagina.evaluate("navigator.serviceWorker.ready.then(r => r.getNotifications()).then(n => n.map(x => x.title + ' | ' + x.body))")
            if len(titulos) == 2:
                break
            pagina.wait_for_timeout(100)
        assert sorted(titulos) == ["IPVA · em breve | vence em 10 dias (25/12/2026)", "Revisão · em breve | faltam 258 km (aos 12.000 km)"], titulos
        print("ok  notificações do service worker:", titulos)

        tela("painel")
        expect(pagina.locator("#alertas .alerta")).to_have_count(2)
        tela("manutencao")

        dlg_s = pagina.locator("#dlg-servico")
        pagina.locator("#lista-lembretes li", has_text="Revisão").locator("[data-concluir]").click()
        expect(dlg_s.locator("[name=km]")).to_have_value("11742")
        dlg_s.locator("[name=custo]").fill("450,00")
        dlg_s.locator("button[type=submit]").click()
        expect(dlg_s).to_be_hidden()
        expect(aviso).to_contain_text("15/12/2027")
        expect(aviso).to_contain_text("aos 21.742 km")
        pagina.locator("#lista-lembretes li", has_text="IPVA").locator("[data-concluir]").click()
        dlg_s.locator("[name=custo]").fill("1.250,00")
        dlg_s.locator("button[type=submit]").click()
        expect(dlg_s).to_be_hidden()
        expect(aviso).to_contain_text("25/12/2027")
        expect(pagina.locator("#lista-lembretes .selo.ok")).to_have_count(2)
        expect(pagina.locator("#lista-servicos li button.item")).to_have_count(2)
        tela("painel")
        expect(pagina.locator("#alertas .alerta")).to_have_count(0)
        assert "manutenção R$ 1.700,00" in pagina.locator("#resumo").inner_text()
        print("ok  concluir revisão/IPVA: serviço gravado e lembrete renovado (12 meses / +10.000 km; 25/12/2027)")
        tela("manutencao")
        foto("manutencao")

        # ------------------------------------------------ backup: exportar, importar, recusar arquivo ruim
        tela("painel")
        with pagina.expect_download() as baixado:
            pagina.locator("#exportar").click()
        caminho = baixado.value.path()
        backup = json.loads(pathlib.Path(caminho).read_text())
        assert [len(backup[k]) for k in ("abastecimentos", "servicos", "lembretes")] == [6, 2, 2]
        expect(pagina.locator("#backup-info")).to_contain_text("Último backup: 15/12/2026")
        pagina.locator("#importar-arquivo").set_input_files(caminho)
        expect(aviso).to_contain_text("Backup restaurado: 6 abastecimentos, 2 serviço(s) e 2 lembretes")
        ruim = json.loads(json.dumps(backup))
        ruim["abastecimentos"][3]["km"] = 10500
        pagina.locator("#importar-arquivo").set_input_files(files=[{"name": "ruim.json", "mimeType": "application/json", "buffer": json.dumps(ruim).encode()}])
        expect(aviso).to_contain_text("Backup, abastecimentos nº 4: Odômetro")
        assert "1.742 km" in pagina.locator("#resumo").inner_text()
        print("ok  backup: exporta (6/2/2), restaura e recusa arquivo com km errado sem mexer nos dados")

        # ------------------------------------------------ OBD com ELM327 simulado
        tela("obd")
        pagina.locator("#obd-conectar").click()
        expect(pagina.locator("#obd-status")).to_have_text("Conectado a OBDII (ELM327 v1.5).")
        medidor = lambda chave: pagina.locator(f'.medidor[data-chave="{chave}"] strong')
        expect(medidor("rpm")).to_have_text("2.000")
        expect(medidor("velocidade")).to_have_text("60")
        expect(medidor("arrefecimento")).to_have_text("90")
        expect(medidor("bateria")).to_have_text("12,6")
        expect(medidor("tanque")).to_have_text("50")
        expect(pagina.locator('.medidor[data-chave="admissao"]')).to_have_count(0, timeout=20000)
        expect(pagina.locator("#obd-instantaneo")).to_have_text("10,0")
        expect(pagina.locator("#obd-fonte")).to_contain_text("PID 5E")
        opcoes = pagina.evaluate("window.__elmOpcoes")
        assert opcoes["acceptAllDevices"] and len(opcoes["optionalServices"]) == 4
        print("ok  OBD: rpm 2.000, 60 km/h, 90 °C, 12,6 V, tanque 50%; ar de admissão sem resposta sumiu; 10,0 km/l pelo PID 5E")

        pagina.locator("#dtc-ler").click()
        expect(pagina.locator("#dtc-lista li")).to_have_count(6)
        expect(pagina.locator("#obd-luz")).to_have_text("Luz de injeção: ACESA.")
        dtcs = pagina.locator("#dtc-lista").inner_text()
        for trecho in ("P0420", "Catalisador", "P0700", "Transmissão", "U0100", "P0171", "pendente"):
            assert trecho in dtcs, (trecho, dtcs)
        foto("obd")
        pagina.locator("#dtc-apagar").click()
        expect(pagina.locator("#dtc-lista")).to_have_text("Nenhum código de falha.")
        expect(pagina.locator("#obd-luz")).to_have_text("Luz de injeção: apagada.")
        print("ok  DTC: 5 confirmados + 1 pendente com descrição; apagar → nenhum código, luz apagada")

        pagina.locator("#obd-desconectar").click()
        expect(pagina.locator("#obd-status")).to_have_text("Desconectado.")
        pagina.evaluate("window.__elm.fluxo = false")
        pagina.locator("#obd-conectar").click()
        expect(pagina.locator("#obd-fonte")).to_contain_text("MAF")
        expect(pagina.locator("#obd-fonte")).to_contain_text("etanol")
        expect(pagina.locator("#obd-instantaneo")).to_have_text("11,3")   # 10 g/s etanol → 5,3 L/h → 60 km/h
        pagina.evaluate("window.__elmDerrubar()")
        expect(pagina.locator("#obd-status")).to_have_text("O adaptador desconectou.")
        pagina.evaluate("window.__elm.protocolo = 'A3'")
        pagina.locator("#obd-conectar").click()
        expect(pagina.locator("#obd-status")).to_contain_text("não é CAN")
        print("ok  OBD: consumo pela MAF (11,3 km/l com etanol), queda do adaptador e protocolo não-CAN tratados")

        # ------------------------------------------------ offline
        contexto.set_offline(True)
        pagina.reload()
        expect(pagina.locator("#titulo")).to_have_text("Painel")
        tela("abastecer")
        expect(pagina.locator("#lista-abast li button.item")).to_have_count(6)
        contexto.set_offline(False)
        print("ok  sem internet: o app abre do cache com os dados")

        # Erros só os provocados de propósito (validação mostrada na tela).
        esperados = ("precisa ser maior", "maior que zero", "Informe a data", "Backup, abastecimentos", "desconectou", "não é CAN")
        inesperados = [e for e in erros_console if not any(x in e for x in esperados)] + erros_pagina
        assert not inesperados, inesperados
        print("ok  nenhum erro inesperado no console")
        navegador.close()


if __name__ == "__main__":
    main()
