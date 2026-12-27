"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link'; 
import { usePathname } from 'next/navigation';
import Image from 'next/image'; 
import { Menu, X, Instagram, Facebook, ChevronDown, Package, Home, Info, Phone, Camera } from 'lucide-react';
import { Great_Vibes, Playfair_Display } from 'next/font/google';
import AnchorLink from './AnchorLink';
import ThemeToggle from './ThemeToggle';
import { getApiUrl } from '../lib/api';
import { categoryPath } from '../lib/site';
import type { Category } from '../types';

const cursiveFont = Great_Vibes({
  subsets: ['latin'],
  weight: '400',
});

const serifFont = Playfair_Display({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
});

// Los rubros llegan ya cargados desde el servidor (layout raíz): así están en
// el HTML que leen los buscadores y el menú no arranca en "Cargando…". Solo si
// el servidor no pudo traerlos se vuelven a pedir desde el navegador.
export default function Header({ initialCategories = [] }: { initialCategories?: Category[] }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  const [catalogos, setCatalogos] = useState<Category[]>(initialCategories);
  const [catStatus, setCatStatus] = useState<'loading' | 'ready' | 'error'>(initialCategories.length ? 'ready' : 'loading');
  const [logoError, setLogoError] = useState(false);
  // El panel tiene su propio menú (AdminShell): ahí el encabezado del sitio sobra.
  const pathname = usePathname() || '';
  // …ni en el login de la app del panel (/ingresar).
  const isAdmin = pathname.startsWith('/admin') || pathname.startsWith('/ingresar');

  const fetchCategories = async () => {
    setCatStatus('loading');
    try {
      const res = await fetch(`${getApiUrl()}/categories`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setCatalogos(await res.json());
      setCatStatus('ready');
    } catch (error) {
      console.error("Error al cargar categorías en el menú:", error);
      setCatStatus('error');
    }
  };

  useEffect(() => {
    // queueMicrotask: fetchCategories pone "loading" de entrada, y la regla
    // más nueva de eslint-plugin-react-hooks ya no deja llamar algo que
    // actualiza estado de forma directa/síncrona dentro de un efecto (antes
    // de esta versión de Next no lo marcaba). Sigue corriendo antes del
    // primer pintado, así que no hay ningún retraso real para quien mira la página.
    if (initialCategories.length === 0) queueMicrotask(() => { fetchCategories(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    // Al girar una tablet se pasa al menú de escritorio (lg): si el del celular
    // quedara abierto, estaría oculto pero la página seguiría sin poder bajar.
    const desktop = window.matchMedia('(min-width: 64rem)');
    const close = () => setIsMenuOpen(false);
    desktop.addEventListener('change', close);
    return () => {
      document.body.style.overflow = 'unset';
      desktop.removeEventListener('change', close);
    };
  }, [isMenuOpen]);

  if (isAdmin) return null;

  return (
    <>
      <header className="sticky top-0 z-40 w-full bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-20">
            
            {/* LOGO */}
            <Link href="/" className="shrink-0 flex items-center cursor-pointer group">
              {!logoError ? (
                <Image 
                  src="/logo.png" 
                  alt="LT Recepciones Logo" 
                  width={250} 
                  height={80} 
                  className="h-14 md:h-16 w-auto mr-2 object-contain" 
                  priority 
                  onError={() => setLogoError(true)} 
                />
              ) : (
                <div className="w-12 h-12 bg-blue-900 rounded-full flex items-center justify-center mr-3 group-hover:rotate-6 transition-transform shadow-md">
                  <span className="text-white font-bold text-xl">LT</span>
                </div>
              )}
              <span className={`text-3xl md:text-5xl text-black dark:text-white ${cursiveFont.className} mt-3`}>
                Recepciones
              </span>
            </Link>

            {/* MENÚ DE ESCRITORIO */}
            <div className="hidden lg:flex items-center space-x-8">
              <nav className="flex space-x-8 items-center">
                
                {/* BOTÓN CATÁLOGOS */}
                <div 
                  className="relative"
                  onMouseEnter={() => setIsCatalogOpen(true)}
                  onMouseLeave={() => setIsCatalogOpen(false)}
                >
                  <button 
                    onClick={() => setIsCatalogOpen(!isCatalogOpen)}
                    aria-expanded={isCatalogOpen}
                    aria-haspopup="true"
                    className={`flex items-center text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-[#3b9dff] font-medium tracking-wide transition-all duration-300 transform hover:scale-105 cursor-pointer py-2 ${serifFont.className}`}
                  >
                    Catálogos 
                    <ChevronDown className={`ml-1 w-4 h-4 transition-transform duration-300 ${isCatalogOpen ? 'rotate-180' : ''}`} />
                  </button>
                  
                  {/* MENÚ DESPLEGABLE (CATÁLOGOS PC) */}
                  <div 
                    className={`absolute top-full w-64 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-xl shadow-xl py-2 flex flex-col transform transition-all duration-300 ease-out origin-top ${
                      isCatalogOpen 
                        ? 'opacity-100 translate-y-0 visible pointer-events-auto' 
                        : 'opacity-0 -translate-y-4 invisible pointer-events-none'
                    }`}
                  >
                    <Link 
                      href="/catalogos" 
                      onClick={() => setIsCatalogOpen(false)} 
                      className={`px-5 py-3 text-base font-bold tracking-wide text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-[#3b9dff] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-200 block border-b border-slate-50 dark:border-slate-800 ${serifFont.className}`}
                    >
                      Ver todo el catálogo
                    </Link>
                    <div className="max-h-64 overflow-y-auto">
                      {catStatus === 'loading' && (
                        <p className={`px-5 py-3 text-sm text-slate-500 dark:text-slate-400 ${serifFont.className}`}>Cargando categorías…</p>
                      )}
                      {catStatus === 'error' && (
                        <button onClick={fetchCategories} className={`block w-full text-left px-5 py-3 text-sm text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${serifFont.className}`}>
                          No se pudieron cargar las categorías. Tocá para reintentar.
                        </button>
                      )}
                      {catalogos.map((cat) => (
                        <Link
                          key={cat.id}
                          href={categoryPath(cat)}
                          onClick={() => setIsCatalogOpen(false)}
                          className={`block px-5 py-2.5 text-base tracking-wide text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-[#3b9dff] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-200 ${serifFont.className}`}
                        >
                          {cat.name}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Enlaces Principales (También les puse la fuente elegante) */}
                <AnchorLink href="/#nuestro-trabajo" className={`text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-[#3b9dff] font-medium tracking-wide transition-all duration-300 transform hover:scale-105 ${serifFont.className}`}>
                  Nosotros
                </AnchorLink>

                <AnchorLink href="/#galeria" className={`text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-[#3b9dff] font-medium tracking-wide transition-all duration-300 transform hover:scale-105 ${serifFont.className}`}>
                  Galería
                </AnchorLink>

                <AnchorLink href="/#contacto" className={`text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-[#3b9dff] font-medium tracking-wide transition-all duration-300 transform hover:scale-105 ${serifFont.className}`}>
                  Contáctenos
                </AnchorLink>

              </nav>

              <div className="h-6 w-px bg-slate-200 dark:bg-slate-700"></div>

              {/* REDES SOCIALES */}
              <div className="flex items-center space-x-4">
                <a href="https://www.instagram.com/ltrecepciones?igsh=Z2xoNWVrOXQ0amg2" target="_blank" rel="noopener noreferrer" 
                   className="text-black dark:text-white hover:text-blue-700 dark:hover:text-[#3b9dff] transition-all duration-300 transform hover:scale-110" 
                   title="Síguenos en Instagram" aria-label="Instagram de LT Recepciones">
                  <Instagram className="w-5 h-5" />
                </a>
                <a href="https://www.facebook.com/share/14VSpY6d3hm/?mibextid=wwXIfr" target="_blank" rel="noopener noreferrer"
                   className="text-black dark:text-white hover:text-blue-700 dark:hover:text-[#3b9dff] transition-all duration-300 transform hover:scale-110"
                   title="Síguenos en Facebook" aria-label="Facebook de LT Recepciones">
                  <Facebook className="w-5 h-5" />
                </a>
              </div>

              <div className="h-6 w-px bg-slate-200 dark:bg-slate-700"></div>

              {/* MODO CLARO / OSCURO: para verlo a mano sin depender del celular */}
              <ThemeToggle className="p-2.5 text-slate-900 dark:text-slate-100 hover:text-blue-900 dark:hover:text-[#3b9dff] hover:bg-blue-50 dark:hover:bg-slate-800 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl transition-colors cursor-pointer" />
            </div>

            {/* MÓVIL */}
            <div className="lg:hidden flex items-center gap-2">
              <ThemeToggle className="p-2.5 text-slate-900 dark:text-slate-100 hover:text-blue-900 dark:hover:text-[#3b9dff] hover:bg-blue-50 dark:hover:bg-slate-800 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl transition-colors cursor-pointer" />
              <button
                onClick={() => setIsMenuOpen(true)}
                aria-label="Abrir menú"
                aria-expanded={isMenuOpen}
                className="p-2.5 text-slate-900 dark:text-slate-100 hover:text-blue-900 dark:hover:text-[#3b9dff] hover:bg-blue-50 dark:hover:bg-slate-800 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl transition-colors cursor-pointer"
              >
                <Menu className="w-6 h-6" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* MENÚ MÓVIL SIDEBAR */}
      <div 
        className={`lg:hidden fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 transition-opacity duration-300 ${isMenuOpen ? 'opacity-100 visible' : 'opacity-0 invisible'}`}
        onClick={() => setIsMenuOpen(false)}
      ></div>

      <div className={`lg:hidden fixed top-0 right-0 h-dvh w-[80vw] max-w-[320px] bg-white dark:bg-slate-950 shadow-2xl z-50 transform transition-transform duration-300 ease-out flex flex-col ${isMenuOpen ? 'translate-x-0' : 'translate-x-full'}`}>
        
        <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-slate-800">
          <Link href="/" onClick={() => setIsMenuOpen(false)} aria-label="LT Recepciones, ir al inicio" className="flex items-center">
            {!logoError ? (
              <Image
                src="/logo.png"
                alt="LT Recepciones Logo"
                width={250}
                height={80}
                className="h-11 w-auto mr-1 object-contain"
              />
            ) : (
              <span className="font-light text-xl tracking-tight text-slate-900 dark:text-slate-100">LT</span>
            )}
            <span className={`ml-1 text-2xl text-black dark:text-white mt-2 ${cursiveFont.className}`}>Recepciones</span>
          </Link>
          <button 
            onClick={() => setIsMenuOpen(false)} 
            aria-label="Cerrar menú"
            className="p-2 text-[#004080] dark:text-[#3b9dff] hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-slate-800 rounded-full transition-colors cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-6 px-5 space-y-8">
          
          {/* OPCIONES DEL MENÚ MÓVIL CON FUENTE DE LUJO */}
          <nav className="space-y-2">
            <Link href="/" onClick={() => setIsMenuOpen(false)} 
              className={`flex items-center px-4 py-3 text-lg tracking-wide font-medium text-slate-900 dark:text-slate-100 hover:text-blue-900 dark:hover:text-[#3b9dff] hover:bg-blue-50 dark:hover:bg-slate-800 rounded-xl transition-colors ${serifFont.className}`}
            >
              <Home className="w-5 h-5 mr-3 text-[#004080] dark:text-[#3b9dff]" /> Inicio
            </Link>
            <AnchorLink href="/#nuestro-trabajo" onNavigate={() => setIsMenuOpen(false)}
              className={`flex items-center px-4 py-3 text-lg tracking-wide font-medium text-slate-900 dark:text-slate-100 hover:text-blue-900 dark:hover:text-[#3b9dff] hover:bg-blue-50 dark:hover:bg-slate-800 rounded-xl transition-colors ${serifFont.className}`}
            >
              <Info className="w-5 h-5 mr-3 text-[#004080] dark:text-[#3b9dff]" /> Nosotros
            </AnchorLink>
            <AnchorLink href="/#galeria" onNavigate={() => setIsMenuOpen(false)}
              className={`flex items-center px-4 py-3 text-lg tracking-wide font-medium text-slate-900 dark:text-slate-100 hover:text-blue-900 dark:hover:text-[#3b9dff] hover:bg-blue-50 dark:hover:bg-slate-800 rounded-xl transition-colors ${serifFont.className}`}
            >
              <Camera className="w-5 h-5 mr-3 text-[#004080] dark:text-[#3b9dff]" /> Galería
            </AnchorLink>
            <AnchorLink href="/#contacto" onNavigate={() => setIsMenuOpen(false)}
              className={`flex items-center px-4 py-3 text-lg tracking-wide font-medium text-slate-900 dark:text-slate-100 hover:text-blue-900 dark:hover:text-[#3b9dff] hover:bg-blue-50 dark:hover:bg-slate-800 rounded-xl transition-colors ${serifFont.className}`}
            >
              <Phone className="w-5 h-5 mr-3 text-[#004080] dark:text-[#3b9dff]" /> Contacto
            </AnchorLink>
          </nav>

          <div className="w-full h-px bg-slate-100 dark:bg-slate-800"></div>

          {/* OPCIONES DE CATÁLOGOS MÓVIL */}
          <div>
            <Link href="/catalogos" onClick={() => setIsMenuOpen(false)}
              className={`flex items-center px-4 py-2 text-lg font-bold tracking-wide text-slate-900 dark:text-slate-100 mb-2 hover:text-blue-700 dark:hover:text-[#3b9dff] transition-colors ${serifFont.className}`}
            >
              <Package className="w-5 h-5 mr-3 text-[#004080] dark:text-[#3b9dff]" /> Catálogo Completo
            </Link>
            <div className="ml-9 pl-4 space-y-1 border-l-2 border-slate-100 dark:border-slate-800">
              {catStatus === 'loading' && (
                <p className={`py-2 text-sm text-slate-500 dark:text-slate-400 ${serifFont.className}`}>Cargando categorías…</p>
              )}
              {catStatus === 'error' && (
                <button onClick={fetchCategories} className={`py-2 text-left text-sm text-red-600 dark:text-red-400 cursor-pointer ${serifFont.className}`}>
                  No se pudieron cargar las categorías. Tocá para reintentar.
                </button>
              )}
              {catalogos.map((cat) => (
                <Link
                  key={cat.id}
                  href={categoryPath(cat)}
                  onClick={() => setIsMenuOpen(false)}
                  className={`block py-2 text-base tracking-wide text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-[#3b9dff] transition-colors ${serifFont.className}`}
                >
                  {cat.name}
                </Link>
              ))}
            </div>
          </div>
        </div>

        <div className="p-5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-center space-x-6">
          <a href="https://www.instagram.com/ltrecepciones?igsh=Z2xoNWVrOXQ0amg2" target="_blank" rel="noopener noreferrer" aria-label="Instagram de LT Recepciones" className="w-10 h-10 bg-white dark:bg-slate-950 shadow-sm border border-slate-200 dark:border-slate-700 rounded-full flex items-center justify-center text-[#004080] dark:text-[#3b9dff] hover:text-white hover:bg-[#004080] transition-all cursor-pointer">
            <Instagram className="w-5 h-5" />
          </a>
          <a href="https://www.facebook.com/share/14VSpY6d3hm/?mibextid=wwXIfr" target="_blank" rel="noopener noreferrer" aria-label="Facebook de LT Recepciones" className="w-10 h-10 bg-white dark:bg-slate-950 shadow-sm border border-slate-200 dark:border-slate-700 rounded-full flex items-center justify-center text-[#004080] dark:text-[#3b9dff] hover:text-white hover:bg-[#004080] transition-all cursor-pointer">
            <Facebook className="w-5 h-5" />
          </a>
        </div>
      </div>
    </>
  );
}