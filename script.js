// ============================================================
// SCROLL SUAVE
// ============================================================

document.querySelectorAll('a[href^="#"]').forEach(anchor => {

    anchor.addEventListener("click", function (e) {

        const destino = document.querySelector(
            this.getAttribute("href")
        );

        if (!destino) return;

        e.preventDefault();

        destino.scrollIntoView({
            behavior: "smooth"
        });

    });

});


// ============================================================
// MENU HAMBÚRGUER (tablet e celular)
// ============================================================

const header = document.querySelector("header");
const menuToggle = document.querySelector(".menu-toggle");

function definirMenu(aberto) {
    header.classList.toggle("menu-aberto", aberto);
    menuToggle.setAttribute("aria-expanded", aberto);
    menuToggle.setAttribute("aria-label", aberto ? "Fechar menu" : "Abrir menu");
    menuToggle.querySelector("i").className = aberto ? "bi bi-x-lg" : "bi bi-list";
}

menuToggle.addEventListener("click", () => {
    definirMenu(!header.classList.contains("menu-aberto"));
});

// fecha o menu ao escolher um link
document.querySelectorAll("#menu-principal a").forEach(link => {
    link.addEventListener("click", () => definirMenu(false));
});


// ============================================================
// ELEMENTOS
// ============================================================

const menuItems = document.querySelectorAll(
    ".aulas .menu-item"
);

const aulasBadge = document.getElementById(
    "aulasBadge"
);

const aulasTitulo = document.getElementById(
    "aulasTitulo"
);

const aulasDescricao = document.getElementById(
    "aulasDescricao"
);

const aulasLista = document.getElementById(
    "aulasLista"
);

const aulasImagem = document.getElementById(
    "aulasImagem"
);

const aulasFeature = document.getElementById(
    "aulasFeature"
);


// ============================================================
// CRIAR MINI CARDS
// ============================================================

function criarMiniCards(itens) {

    aulasLista.innerHTML = "";

    for (let i = 0; i < itens.length; i += 2) {

        const card =
            document.createElement("div");

        card.classList.add(
            "aulas-mini-card"
        );

        const icon =
            document.createElement("span");

        const iconeBi =
            document.createElement("i");

        iconeBi.className = "bi " + itens[i];
        iconeBi.setAttribute("aria-hidden", "true");
        icon.appendChild(iconeBi);

        const texto =
            document.createElement("p");

        texto.textContent =
            itens[i + 1];

        card.appendChild(icon);

        card.appendChild(texto);

        aulasLista.appendChild(card);

    }

}


// ============================================================
// IMAGEM DAS AULAS (pré-carrega antes de trocar, sem tela em branco)
// ============================================================

const cacheImagens = {};

function carregarImagem(src) {
    if (!cacheImagens[src]) {
        const img = new Image();
        img.decoding = "async";
        img.src = src;
        cacheImagens[src] = (img.decode ? img.decode() : Promise.resolve())
            .catch(() => {})
            .then(() => img);
    }
    return cacheImagens[src];
}

let trocaAtual = 0;

function trocarImagemAulas(src, alt) {
    const absoluto = new URL(src, document.baseURI).href;
    if (aulasImagem.src === absoluto) return;

    const minhaTroca = ++trocaAtual;
    aulasImagem.style.opacity = "0";
    aulasImagem.style.transform = "scale(1.03)";

    Promise.all([
        carregarImagem(src),
        new Promise((r) => setTimeout(r, 180))
    ]).then(() => {
        // se o usuário clicou em outra aba nesse meio tempo, ignora
        if (minhaTroca !== trocaAtual) return;
        aulasImagem.src = src;
        aulasImagem.alt = alt;
        aulasImagem.style.opacity = "1";
        aulasImagem.style.transform = "scale(1)";
    });
}

// pré-carrega as imagens das outras aulas quando a seção se aproxima
if ("IntersectionObserver" in window) {
    const obsAulas = new IntersectionObserver((entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        menuItems.forEach((btn) => carregarImagem(btn.dataset.image));
        obsAulas.disconnect();
    }, { rootMargin: "400px" });
    obsAulas.observe(aulasFeature);
} else {
    menuItems.forEach((btn) => carregarImagem(btn.dataset.image));
}


// ============================================================
// TROCA DE CONTEÚDO
// ============================================================

function atualizarConteudo(item) {

    menuItems.forEach((btn) => {

        btn.classList.remove("active");

    });

    item.classList.add("active");

    aulasBadge.textContent =
        item.dataset.badge;

    aulasTitulo.textContent =
        item.dataset.title;

    aulasDescricao.textContent =
        item.dataset.description;

    // ========================================================
    // MARCA D'ÁGUA
    // ========================================================

    aulasFeature.classList.remove(
        "basico",
        "conversacao",
        "entrevistas",
        "negocios",
        "viagens"
    );

    aulasFeature.classList.add(
        item.dataset.watermark
    );

    // ========================================================
    // IMAGEM
    // ========================================================

    trocarImagemAulas(item.dataset.image, item.dataset.alt);

    // ========================================================
    // MINI CARDS
    // ========================================================

    const itensLista =
        item.dataset.items.split("|");

    criarMiniCards(itensLista);

}


// ============================================================
// EVENTOS DOS BOTÕES
// ============================================================

menuItems.forEach((item) => {

    item.addEventListener("click", () => {

        atualizarConteudo(item);

    });

});


// ============================================================
// CARROSSEL DE PROFESSORAS
// ============================================================

(function() {

    const images = document.querySelectorAll(".professoras-carousel .carousel-image");
    if (images.length < 2) return;

    const FADE = 800;
    let current = 0;
    let timer = null;

    function proxima() {
        const anterior = images[current];
        current = (current + 1) % images.length;
        const nova = images[current];

        // só troca quando a próxima foto já estiver decodificada
        const pronta = nova.decode ? nova.decode().catch(() => {}) : Promise.resolve();

        pronta.then(() => {
            nova.classList.add("active", "topo");
            nova.removeAttribute("aria-hidden");
            anterior.setAttribute("aria-hidden", "true");

            setTimeout(() => {
                anterior.classList.remove("active");
                nova.classList.remove("topo");
            }, FADE);
        });
    }

    function iniciar() {
        if (!timer) timer = setInterval(proxima, 4000);
    }

    function parar() {
        clearInterval(timer);
        timer = null;
    }

    // não troca com a aba em segundo plano (evita fotos "atropeladas" ao voltar)
    document.addEventListener("visibilitychange", () => {
        document.hidden ? parar() : iniciar();
    });

    iniciar();

})();
