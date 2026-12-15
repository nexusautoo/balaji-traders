import React from 'react';
import {
  Building2,
  MapPin,
  Phone,
  Mail,
  MessageSquare,
  Package,
  ShieldCheck,
  ArrowRight,
  LogIn,
} from 'lucide-react';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate }) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="flex items-center gap-3 group"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 text-white font-extrabold text-base shadow-md shadow-blue-600/20">
              BT
            </div>
            <div>
              <span className="block text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                Balaji Traders
              </span>
              <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Wholesale Trading &amp; Supply &bull; Hyderabad
              </span>
            </div>
          </a>

          <nav className="flex items-center gap-3 sm:gap-5">
            <a
              href="/privacy-policy"
              onClick={(e) => handleLinkClick(e, '/privacy-policy')}
              className="text-xs sm:text-sm font-medium text-slate-600 hover:text-blue-600 dark:text-slate-300 dark:hover:text-blue-400 transition"
            >
              Privacy Policy
            </a>
            <a
              href="/login"
              onClick={(e) => handleLinkClick(e, '/login')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-slate-900 transition"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Portal Login</span>
            </a>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {/* Hero & About Section */}
        <section className="relative overflow-hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40">
          <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[36rem] h-[20rem] bg-blue-600/8 dark:bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/50 px-3 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 mb-5">
                <Building2 className="h-3.5 w-3.5" />
                <span>Registered Wholesale Business &bull; Hyderabad, Telangana</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                Balaji Traders
              </h1>

              <p className="mt-5 text-base sm:text-lg leading-relaxed text-slate-600 dark:text-slate-300">
                Balaji Traders is a Hyderabad-based wholesale trading and commercial supply business serving retail partners and B2B buyers across Telangana and surrounding regions with quality merchandise, photo frames, and general trading goods. We use official WhatsApp Business messaging to share product updates, catalog offers, and order communications with opted-in customers.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a
                  href="tel:+917569033186"
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/20 hover:bg-blue-500 transition"
                >
                  <Phone className="h-4 w-4" />
                  <span>+91 75690 33186</span>
                </a>
                <a
                  href="mailto:balajiinexus@gmail.com"
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/80 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  <Mail className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>balajiinexus@gmail.com</span>
                </a>
                <a
                  href="/privacy-policy"
                  onClick={(e) => handleLinkClick(e, '/privacy-policy')}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <span>Privacy Policy</span>
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            </div>

            {/* Business Highlights */}
            <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 mb-4">
                  <Package className="h-5 w-5" />
                </div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Wholesale Merchandise
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Consistent B2B supply of photo frames, general trading goods, and commercial merchandise tailored for retail partners across Telangana.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 mb-4">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Official WhatsApp Updates
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Timely catalog offers, product arrivals, and order communications delivered via the official Meta WhatsApp Business Cloud API to opted-in customers.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 mb-4">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Transparent Communication
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Customer contact data is protected and never sold. Opted-in recipients can reply STOP at any time to unsubscribe immediately.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Contact & Registered Office Section */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="mb-8">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Contact &amp; Registered Office
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Reach our Hyderabad office for wholesale inquiries, B2B supply partnerships, or customer support.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
              <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                <MapPin className="h-4 w-4" />
                <span>Registered Address (GST)</span>
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                Balaji Traders
              </p>
              <p className="mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                Legal Name: Babita Kanodia (Proprietor)
              </p>
              <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                1-3-1026/8&amp;9, Kavadiguda Road, Kavadiguda, Hyderabad, Telangana 500080
              </p>
              <p className="mt-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                GSTIN: 36AGAPK2972M1Z4
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
              <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                <Phone className="h-4 w-4" />
                <span>Phone</span>
              </div>
              <a
                href="tel:+917569033186"
                className="mt-3 inline-block text-base font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition"
              >
                +91 75690 33186
              </a>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Business &amp; wholesale desk
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
              <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                <Mail className="h-4 w-4" />
                <span>Email</span>
              </div>
              <a
                href="mailto:balajiinexus@gmail.com"
                className="mt-3 inline-block text-base font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition break-all"
              >
                balajiinexus@gmail.com
              </a>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Orders, support &amp; privacy inquiries
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>&copy; 2026 Babita Kanodia, trading as Balaji Traders, Hyderabad</p>
          <div className="flex items-center gap-5">
            <a
              href="/privacy-policy"
              onClick={(e) => handleLinkClick(e, '/privacy-policy')}
              className="font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition"
            >
              Privacy Policy
            </a>
            <a
              href="/login"
              onClick={(e) => handleLinkClick(e, '/login')}
              className="font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition"
            >
              Portal Login
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
