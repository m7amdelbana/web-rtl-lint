export function Profile({ t, name }) {
  return (
    <header className="flex pl-4 text-left">
      <ChevronLeft />
      <h1>{t("welcome", { name })}</h1>
      <button>Edit profile</button>
    </header>
  );
}
