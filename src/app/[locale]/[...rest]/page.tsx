import { notFound } from "next/navigation";

// Rotas desconhecidas dentro de /[locale] caem no not-found localizado.
export default function CatchAll() {
  notFound();
}
