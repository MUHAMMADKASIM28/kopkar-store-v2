export default function LoadingScreen({ message = "Memuat data..." }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] w-full animate-in fade-in duration-300">
      <div className="relative flex items-center justify-center">
        {/* Animasi Spinner Bundar */}
        <div className="w-24 h-24 border-4 border-gray-100 border-t-[#0d631b] rounded-full animate-spin"></div>
        
        {/* Logo Kopkar di Tengah */}
        <img
          src="/logo.png"
          alt="Loading"
          className="absolute w-12 h-12 object-contain"
        />
      </div>
      <p className="mt-6 text-gray-500 font-medium text-sm animate-pulse tracking-wide">
        {message}
      </p>
    </div>
  );
}