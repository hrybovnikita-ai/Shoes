import { ApiError } from "../api";

const API_URL = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

function connectionMessage(status) {
  if (status === 502 || status === 503) {
    return "The SHOES API is temporarily unavailable. Start the backend on port 5000, then try again.";
  }
  return status ? `Failed to load products (${status})` : "Cannot reach the SHOES server. Check your connection and try again.";
}

export async function fetchProducts({ signal } = {}) {
  let response;

  try {
    response = await fetch(`${API_URL}/products`, { signal });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw error;
    }
    console.error("Products API error:", error);
    throw new ApiError(connectionMessage(0), 0);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    console.error("Products API error:", response.status);
    throw new ApiError(
      data?.message || data?.error || connectionMessage(response.status),
      response.status,
      data,
    );
  }

  if (!data?.success) {
    throw new ApiError(data?.error || data?.message || "Unable to load products", response.status, data);
  }

  return data.products || [];
}
