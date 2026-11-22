const burger = document.getElementById('burger-menu');
const menu = document.getElementById('full-menu');

burger.addEventListener('click', () => {
    menu.classList.toggle('hidden');
    burger.classList.toggle('open');
});