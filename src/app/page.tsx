import { HallSelectionProvider } from "@/components/HallSelectionContext";
import { Header } from "@/components/Header";
import { HeroSection } from "@/components/HeroSection";
import { HallsSection } from "@/components/HallsSection";
import { CalculatorSection } from "@/components/CalculatorSection";
import { AmenitiesSection } from "@/components/AmenitiesSection";
import { ReviewsAndLocationSection } from "@/components/ReviewsAndLocationSection";
import { Footer } from "@/components/Footer";
import { isPrintPackEnabled } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const enablePrintPack = await isPrintPackEnabled();

  return (
    <HallSelectionProvider>
      <div className="min-h-screen flex flex-col bg-canvas text-ink">
        <Header />
        <main className="flex-1">
          <HeroSection />
          <HallsSection />
          <CalculatorSection enablePrintPack={enablePrintPack} />
          <AmenitiesSection />
          <ReviewsAndLocationSection />
        </main>
        <Footer />
      </div>
    </HallSelectionProvider>
  );
}
